"""Integration and unit tests for imagery selection, history, footprint, CSV export, and exploration."""
from __future__ import annotations

import asyncio
import csv
from datetime import date, datetime, timezone
import io
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
import httpx
import numpy as np
from psycopg import sql
from psycopg.rows import dict_row
from pyproj import Transformer
import pytest
import rasterio
from rasterio.transform import from_origin
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app import accounts, main
from app.database import ROOT, connect
from app.satellite import BandAsset, EarthSearchProvider, SceneCandidate

PASSWORD = "a memorable testing passphrase"
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}
FARM_PAYLOAD = {
    "name": "Imagery Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}
FOOTPRINT_GEOJSON = {
    "type": "Polygon",
    "coordinates": [[[74.99, 18.99], [75.01, 18.99], [75.01, 19.01], [74.99, 19.01], [74.99, 18.99]]],
}


def _write_scene(
    folder: Path,
    *,
    scene_id: str,
    acquired_at: datetime,
    cloud_cover: float = 5.0,
    scl_value: int = 4,
    red_dn: int = 2500,
    nir_dn: int = 7500,
) -> SceneCandidate:
    folder.mkdir(parents=True, exist_ok=True)
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)

    h10, w10 = 30, 30
    t10 = from_origin(ox, oy, 10.0, 10.0)
    b04 = np.full((h10, w10), red_dn, dtype=np.uint16)
    b08 = np.full((h10, w10), nir_dn, dtype=np.uint16)
    # Add spatial variation so zones can distinguish patch differences when needed.
    b04[:, 15:] = min(9000, red_dn + 1200)
    b08[:, 15:] = max(1200, nir_dn - 1500)

    for name, arr in [
        ("B02", np.full((h10, w10), 2000, dtype=np.uint16)),
        ("B03", np.full((h10, w10), 2500, dtype=np.uint16)),
        ("B04", b04),
        ("B08", b08),
    ]:
        with rasterio.open(
            folder / f"{name}.tif",
            "w",
            driver="GTiff",
            height=h10,
            width=w10,
            count=1,
            dtype="uint16",
            crs="EPSG:32643",
            transform=t10,
            nodata=0,
        ) as dst:
            dst.write(arr, 1)

    t20 = from_origin(ox, oy, 20.0, 20.0)
    with rasterio.open(
        folder / "SCL.tif",
        "w",
        driver="GTiff",
        height=15,
        width=15,
        count=1,
        dtype="uint8",
        crs="EPSG:32643",
        transform=t20,
        nodata=0,
    ) as dst:
        dst.write(np.full((15, 15), scl_value, dtype=np.uint8), 1)

    return SceneCandidate(
        provider="earth-search",
        product="sentinel-2-l2a",
        scene_id=scene_id,
        acquired_at=acquired_at,
        native_resolution_m=10.0,
        crs="EPSG:32643",
        cloud_cover=cloud_cover,
        assets={
            "blue": BandAsset("blue", str(folder / "B02.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "green": BandAsset("green", str(folder / "B03.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "red": BandAsset("red", str(folder / "B04.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "nir": BandAsset("nir", str(folder / "B08.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "scl": BandAsset("scl", str(folder / "SCL.tif"), 1.0, 0.0, 0, 20.0, "EPSG:32643"),
        },
        footprint_geojson=FOOTPRINT_GEOJSON,
    )


@pytest.fixture
def isolated_db(monkeypatch, tmp_path):
    name = "img_sel_" + uuid4().hex
    with connect(autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        try:
            engine = create_engine("postgresql+psycopg://", creator=lambda: connect(name), poolclass=NullPool)
            with engine.connect() as conn:
                conn.exec_driver_sql("CREATE EXTENSION postgis")
                conn.commit()
                cfg = Config(str(ROOT / "backend/alembic.ini"))
                cfg.attributes["connection"] = conn
                command.upgrade(cfg, "head")
            engine.dispose()
            monkeypatch.setenv("DB_NAME", name)
            monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
            accounts.attempts.clear()
            yield name
        finally:
            admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))


class ApiClient:
    def __init__(self):
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app),
            base_url="http://127.0.0.1:5174",
            headers={"origin": "http://127.0.0.1:5174"},
        )

    def request(self, method: str, path: str, **kwargs):
        return asyncio.run(self.client.request(method, "/api" + path, **kwargs))

    def register(self, username: str):
        r = self.request("POST", "/auth/register", json={"username": username, "display_name": "Farmer", "password": PASSWORD})
        assert r.status_code == 201, r.text
        self.client.headers["x-csrf-token"] = r.json()["csrf_token"]
        return r


def test_stac_pagination_truncation_and_duplicate_search_dedup(isolated_db, monkeypatch):
    """Pagination follows STAC next links within budget, reports truncation, and deduplicates discoveries."""
    page_calls = 0

    def _feat(sid: str, dt: str, cloud: float) -> dict:
        return {
            "id": sid,
            "geometry": FOOTPRINT_GEOJSON,
            "properties": {"datetime": dt, "eo:cloud_cover": cloud},
            "assets": {
                "blue": {"href": f"https://example.test/{sid}_b02.tif"},
                "green": {"href": f"https://example.test/{sid}_b03.tif"},
                "red": {"href": f"https://example.test/{sid}_b04.tif"},
                "nir": {"href": f"https://example.test/{sid}_b08.tif"},
                "scl": {"href": f"https://example.test/{sid}_scl.tif"},
            },
        }

    def handler(req: httpx.Request) -> httpx.Response:
        nonlocal page_calls
        page_calls += 1
        url_str = str(req.url)
        if "page=2" in url_str:
            return httpx.Response(
                200,
                json={
                    "features": [_feat("S2A_43QDB_20261120_0_L2A", "2026-11-20T05:30:00Z", 42.0)],
                    "links": [{"rel": "next", "href": "https://mock.stac/v1/search?page=3"}],
                },
            )
        if "page=3" in url_str:
            return httpx.Response(
                200,
                json={"features": [], "links": []},
            )
        return httpx.Response(
            200,
            json={
                "features": [_feat("S2B_43QDB_20261214_0_L2A", "2026-12-14T05:30:00Z", 18.0)],
                "links": [{"rel": "next", "href": "https://mock.stac/v1/search?page=2", "method": "POST", "body": {"page": 2}, "merge": True}],
            },
        )

    prov = EarthSearchProvider(
        stac_url="https://mock.stac/v1",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        max_retries=0,
    )
    items, meta = prov.search_scenes_with_meta(
        SHAPE,
        date(2026, 11, 1),
        date(2026, 12, 18),
        max_pages=2,
    )
    assert page_calls == 2
    assert len(items) == 2
    assert meta["truncated"] is True
    assert items[0].footprint_geojson == FOOTPRINT_GEOJSON

    # Repeated API searches must deduplicate farm_scene_discoveries per (farm, boundary_version, scene).
    user = ApiClient()
    user.register("pag_owner")
    farm_id = user.request("POST", "/farms", json=FARM_PAYLOAD).json()["id"]

    monkeypatch.setattr("app.analyses.EarthSearchProvider", lambda **_kw: EarthSearchProvider(stac_url="https://mock.stac/v1", client=httpx.Client(transport=httpx.MockTransport(handler)), max_retries=0))
    for _ in range(2):
        res = user.request(
            "POST",
            f"/farms/{farm_id}/scenes/search",
            json={"start_date": "2026-11-01", "end_date": "2026-12-18"},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert len(body["items"]) == 2
        assert all(i["usable_coverage_fraction"] is None for i in body["items"])
        assert {i["cloud_cover"] for i in body["items"]} == {18.0, 42.0}

    with connect(row_factory=dict_row) as conn:
        cnt = conn.execute("SELECT count(*) AS n FROM farm_scene_discoveries WHERE farm_id = %s", (farm_id,)).fetchone()["n"]
        assert cnt == 2


def test_selected_scene_processed_exactly_over_alternative(isolated_db, tmp_path, monkeypatch):
    """Selecting a specific scene must process that exact scene (not a higher-priority sibling on the same day)."""
    user = ApiClient()
    user.register("sel_owner")
    farm = user.request("POST", "/farms", json=FARM_PAYLOAD).json()
    farm_id = farm["id"]
    season_id = farm["seasons"][0]["id"]

    day = datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc)
    clearer_other = _write_scene(tmp_path / "a", scene_id="S2_SIBLING_CLEAR", acquired_at=day, cloud_cover=1.0, red_dn=1500, nir_dn=7500)
    chosen_target = _write_scene(tmp_path / "b", scene_id="S2_USER_CHOSEN", acquired_at=day, cloud_cover=25.0, red_dn=3500, nir_dn=6000)

    class TwoSceneProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes_with_meta(self, **_kw):
            return [clearer_other, chosen_target], {"truncated": False, "limit_reason": None, "pages_fetched": 1}

        def search_scenes(self, **_kw):
            return [clearer_other, chosen_target]

        def resolve_scene_by_id(self, scene_id: str, _geometry=None):
            return chosen_target if scene_id == chosen_target.scene_id else clearer_other

    # Client-provided arbitrary asset URLs must be rejected by strict schema.
    bad_payload = user.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={
            "season_id": season_id,
            "start_date": "2026-12-14",
            "end_date": "2026-12-14",
            "selected_scene": {
                "provider": "earth-search",
                "product": "sentinel-2-l2a",
                "scene_id": "S2_USER_CHOSEN",
                "href": "https://evil.example/band.tif",
            },
        },
    )
    assert bad_payload.status_code == 422

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=TwoSceneProvider(), run_extra_sources=False, **kwargs),
    )
    resp = user.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={
            "season_id": season_id,
            "start_date": "2026-12-14",
            "end_date": "2026-12-14",
            "selected_scene": {
                "provider": "earth-search",
                "product": "sentinel-2-l2a",
                "scene_id": "S2_USER_CHOSEN",
            },
        },
    )
    assert resp.status_code == 202, resp.text
    detail = user.request("GET", f"/analyses/{resp.json()['id']}").json()
    assert detail["state"] == "ready"
    assert detail["target_scene_id"] == "S2_USER_CHOSEN"
    assert [s["scene_id"] for s in detail["sources"] if s["product"] == "sentinel-2-l2a"] == ["S2_USER_CHOSEN"]


def test_selected_cloudy_failed_and_expired_assets_no_silent_fallback(isolated_db, tmp_path, monkeypatch):
    """Cloudy, missing, or expired selected scenes must fail/no_data explicitly rather than picking sibling scenes."""
    user = ApiClient()
    user.register("fail_owner")
    farm_id = user.request("POST", "/farms", json=FARM_PAYLOAD).json()["id"]
    day = datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc)

    clear_sibling = _write_scene(tmp_path / "clear", scene_id="S2_CLEAR_SIBLING", acquired_at=day)
    cloudy_selected = _write_scene(tmp_path / "cloudy", scene_id="S2_CLOUDY_SEL", acquired_at=day, scl_value=9)

    # 1) Cloudy selected scene -> no_data linked to S2_CLOUDY_SEL (never substitutes S2_CLEAR_SIBLING).
    class CloudyProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes(self, **_kw):
            return [clear_sibling, cloudy_selected]

        def resolve_scene_by_id(self, scene_id: str, _geometry=None):
            return cloudy_selected if scene_id == "S2_CLOUDY_SEL" else None

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=CloudyProvider(), run_extra_sources=False, **kwargs),
    )
    r_cloudy = user.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={
            "start_date": "2026-12-14",
            "end_date": "2026-12-14",
            "selected_scene": {"provider": "earth-search", "product": "sentinel-2-l2a", "scene_id": "S2_CLOUDY_SEL"},
        },
    )
    assert r_cloudy.status_code == 202
    d_cloudy = user.request("GET", f"/analyses/{r_cloudy.json()['id']}").json()
    assert d_cloudy["state"] == "no_data"
    assert [s["scene_id"] for s in d_cloudy["sources"]] == ["S2_CLOUDY_SEL"]

    # 2) Unavailable / missing selected scene -> explicit failure (even if radar is included).
    class MissingSceneProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def resolve_scene_by_id(self, scene_id: str, _geometry=None):
            return None

        def search_scenes(self, **_kw):
            return [clear_sibling]

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=MissingSceneProvider(), run_extra_sources=False, **kwargs),
    )
    r_missing = user.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={
            "start_date": "2026-12-14",
            "end_date": "2026-12-14",
            "selected_scene": {"provider": "earth-search", "product": "sentinel-2-l2a", "scene_id": "S2_REMOVED_ID"},
        },
    )
    assert r_missing.status_code == 202
    d_missing = user.request("GET", f"/analyses/{r_missing.json()['id']}").json()
    assert d_missing["state"] == "failed"
    assert "unavailable" in (d_missing["error"] or "").lower()

    # 3) Expired / broken raster asset file -> explicit failure without falling back.
    expired_scene = _write_scene(tmp_path / "exp", scene_id="S2_EXPIRED_ASSET", acquired_at=day)
    Path(expired_scene.assets["red"].href).unlink()

    class ExpiredProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def resolve_scene_by_id(self, scene_id: str, _geometry=None):
            return expired_scene if scene_id == "S2_EXPIRED_ASSET" else None

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=ExpiredProvider(), run_extra_sources=False, **kwargs),
    )
    r_exp = user.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={
            "start_date": "2026-12-14",
            "end_date": "2026-12-14",
            "selected_scene": {"provider": "earth-search", "product": "sentinel-2-l2a", "scene_id": "S2_EXPIRED_ASSET"},
        },
    )
    assert r_exp.status_code == 202
    d_exp = user.request("GET", f"/analyses/{r_exp.json()['id']}").json()
    assert d_exp["state"] == "failed"


def test_scene_cloud_vs_usable_coverage_and_exact_match_reuse(isolated_db, tmp_path, monkeypatch):
    """Scene search distinguishes cloud % from farm coverage and only reuses identical selected analyses."""
    user = ApiClient()
    user.register("reuse_owner")
    farm = user.request("POST", "/farms", json=FARM_PAYLOAD).json()
    farm_id = farm["id"]
    season1 = farm["seasons"][0]["id"]
    season2 = user.request("POST", f"/farms/{farm_id}/seasons", json={"crop": "Wheat", "sowing_date": "2026-12-01"}).json()["id"]

    day = datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc)
    scene = _write_scene(tmp_path / "s", scene_id="S2_REUSE_CHECK", acquired_at=day, cloud_cover=14.0)

    class StubProv:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes_with_meta(self, **_kw):
            return [scene], {"truncated": False}

        def search_scenes(self, **_kw):
            return [scene]

        def resolve_scene_by_id(self, scene_id: str, _geometry=None):
            return scene if scene_id == "S2_REUSE_CHECK" else None

    monkeypatch.setattr("app.analyses.EarthSearchProvider", lambda **_kw: StubProv())
    pre = user.request("POST", f"/farms/{farm_id}/scenes/search", json={"start_date": "2026-12-01", "end_date": "2026-12-18"}).json()
    assert pre["items"][0]["cloud_cover"] == 14.0
    assert pre["items"][0]["usable_coverage_fraction"] is None
    assert pre["items"][0]["analysis_status"] == "not_analysed"

    run_calls = 0

    def _run_hook(self, fn, *args, **kwargs):
        nonlocal run_calls
        run_calls += 1
        fn(*args, provider=StubProv(), run_extra_sources=False, **kwargs)

    monkeypatch.setattr("app.analyses.BackgroundTasks.add_task", _run_hook)
    payload = {
        "season_id": season1,
        "start_date": "2026-12-14",
        "end_date": "2026-12-14",
        "selected_scene": {"provider": "earth-search", "product": "sentinel-2-l2a", "scene_id": "S2_REUSE_CHECK"},
    }
    r1 = user.request("POST", f"/farms/{farm_id}/analyses", json=payload)
    assert r1.status_code == 202 and r1.json()["reused"] is False
    assert run_calls == 1

    # Search now reflects analysed status AND usable farm coverage alongside original scene cloud %.
    post = user.request("POST", f"/farms/{farm_id}/scenes/search", json={"start_date": "2026-12-01", "end_date": "2026-12-18"}).json()
    assert post["items"][0]["cloud_cover"] == 14.0
    assert post["items"][0]["usable_coverage_fraction"] == pytest.approx(1.0)
    assert post["items"][0]["analysis_status"] == "ready"

    # Exact duplicate request reuses existing analysis (status 200, no extra job).
    r2 = user.request("POST", f"/farms/{farm_id}/analyses", json=payload)
    assert r2.status_code == 200 and r2.json()["reused"] is True
    assert r2.json()["id"] == r1.json()["id"]
    assert run_calls == 1

    # Different season or different HLS flag must NOT reuse.
    r_other_season = user.request("POST", f"/farms/{farm_id}/analyses", json={**payload, "season_id": season2})
    assert r_other_season.status_code == 202 and r_other_season.json()["reused"] is False
    assert r_other_season.json()["id"] != r1.json()["id"]


def test_historical_results_retain_original_boundary_after_edit(isolated_db, tmp_path, monkeypatch):
    """Historical analyses preserve their original boundary_version after boundary updates."""
    user = ApiClient()
    user.register("hist_owner")
    farm_id = user.request("POST", "/farms", json=FARM_PAYLOAD).json()["id"]
    day = datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc)
    scene = _write_scene(tmp_path / "hist", scene_id="S2_HIST_V1", acquired_at=day)

    class StubProv:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes_with_meta(self, **_kw):
            return [scene], {"truncated": False}

        def resolve_scene_by_id(self, scene_id: str, _geometry=None):
            return scene if scene_id == "S2_HIST_V1" else None

    monkeypatch.setattr("app.analyses.EarthSearchProvider", lambda **_kw: StubProv())
    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=StubProv(), run_extra_sources=False, **kwargs),
    )
    a1 = user.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={
            "start_date": "2026-12-14",
            "end_date": "2026-12-14",
            "selected_scene": {"provider": "earth-search", "product": "sentinel-2-l2a", "scene_id": "S2_HIST_V1"},
        },
    ).json()
    aid1 = a1["id"]

    # Update farm boundary to version 2.
    assert (
        user.request(
            "PUT",
            f"/farms/{farm_id}/boundary",
            json={
                "expected_version": 1,
                "boundary": {"type": "Polygon", "coordinates": [[[75.0, 19.0], [75.0022, 19.0], [75.0022, 19.0022], [75.0, 19.0022]]]},
            },
        ).status_code
        == 200
    )

    # New search binds to v2 (not analysed on v2 yet), while history retains v1 result.
    search_v2 = user.request("POST", f"/farms/{farm_id}/scenes/search", json={"start_date": "2026-12-01", "end_date": "2026-12-18"}).json()
    assert search_v2["boundary_version"] == 2
    assert search_v2["items"][0]["analysis_status"] == "not_analysed"
    assert search_v2["items"][0]["existing_boundary_version"] == 1

    hist = user.request("GET", f"/farms/{farm_id}/imagery-history").json()
    assert hist["active_boundary_version"] == 2
    assert any(a["id"] == aid1 and a["boundary_version"] == 1 for a in hist["analyses"])
    assert user.request("GET", f"/analyses/{aid1}").json()["boundary_version"] == 1


def test_cross_account_isolation_on_search_history_and_export(isolated_db, tmp_path, monkeypatch):
    """Other users cannot search scenes, read history, or export CSVs belonging to another account."""
    owner, other = ApiClient(), ApiClient()
    owner.register("iso_owner")
    other.register("iso_other")
    farm_id = owner.request("POST", "/farms", json=FARM_PAYLOAD).json()["id"]
    day = datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc)
    scene = _write_scene(tmp_path / "iso", scene_id="S2_ISO", acquired_at=day)

    class StubProv:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes_with_meta(self, **_kw):
            return [scene], {"truncated": False}

        def search_scenes(self, **_kw):
            return [scene]

    monkeypatch.setattr("app.analyses.EarthSearchProvider", lambda **_kw: StubProv())
    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=StubProv(), run_extra_sources=False, **kwargs),
    )
    aid = owner.request("POST", f"/farms/{farm_id}/analyses", json={"start_date": "2026-12-10", "end_date": "2026-12-18"}).json()["id"]

    assert other.request("POST", f"/farms/{farm_id}/scenes/search", json={"start_date": "2026-12-01", "end_date": "2026-12-18"}).status_code == 404
    assert other.request("GET", f"/farms/{farm_id}/imagery-history").status_code == 404
    assert other.request("GET", f"/analyses/{aid}/export.csv").status_code == 404
    assert ApiClient().request("GET", f"/analyses/{aid}/export.csv").status_code == 401


def test_csv_export_ownership_evidence_accuracy_and_formula_escaping(isolated_db, tmp_path, monkeypatch):
    """CSV export must contain provenance fields and escape spreadsheet formulas in user-entered fields."""
    owner = ApiClient()
    owner.register("csv_owner")
    evil_farm = {**FARM_PAYLOAD, "name": "=CMD|'/C calc'!A0"}
    farm = owner.request("POST", "/farms", json=evil_farm).json()
    farm_id = farm["id"]

    base_s = _write_scene(tmp_path / "base", scene_id="S2_CSV_BASE", acquired_at=datetime(2026, 11, 20, 5, 30, tzinfo=timezone.utc), red_dn=2000, nir_dn=7500)
    curr_s = _write_scene(tmp_path / "curr", scene_id="S2_CSV_CURR", acquired_at=datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc), red_dn=3800, nir_dn=5200)

    for sc, s_dt, e_dt in [(base_s, "2026-11-18", "2026-11-22"), (curr_s, "2026-12-12", "2026-12-16")]:
        class OneProv:
            name = "earth-search"
            product = "sentinel-2-l2a"

            def search_scenes(self, _sc=sc, **_kw):
                return [_sc]

        monkeypatch.setattr(
            "app.analyses.BackgroundTasks.add_task",
            lambda self, fn, *args, _p=OneProv(), **kwargs: fn(*args, provider=_p, run_extra_sources=False, **kwargs),
        )
        r = owner.request("POST", f"/farms/{farm_id}/analyses", json={"start_date": s_dt, "end_date": e_dt})
        assert r.status_code == 202
        latest_aid = r.json()["id"]

    assert (
        owner.request(
            "POST",
            f"/farms/{farm_id}/inspections",
            json={
                "analysis_id": latest_aid,
                "findings": "+SUM(1,2) yellow leaves",
                "follow_up": "-1+1 check irrigation",
                "condition_tag": "water_stress",
            },
        ).status_code
        == 201
    )

    csv_resp = owner.request("GET", f"/analyses/{latest_aid}/export.csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    rows = list(csv.DictReader(io.StringIO(csv_resp.text)))
    assert len(rows) >= 1
    first = rows[0]
    assert first["analysis_id"] == latest_aid
    assert first["boundary_version"] == "1"
    assert first["scene_id"] == "S2_CSV_CURR"
    assert first["farm_name"].startswith("'=CMD")
    assert first["inspection_findings"].startswith("'+SUM(1,2)")


def test_temporary_explore_endpoint_stateless_and_validated(isolated_db, monkeypatch):
    """Temporary exploration must validate geometry, require auth, and leave saved farms/history untouched."""
    anon = ApiClient()
    assert anon.request(
        "POST",
        "/explore/scenes/search",
        json={"geometry": SHAPE, "start_date": "2026-12-01", "end_date": "2026-12-18"},
    ).status_code == 401

    user = ApiClient()
    user.register("exp_user")
    bad = user.request(
        "POST",
        "/explore/scenes/search",
        json={
            "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [0, 1], [1, 0], [0, 0]]]},
            "start_date": "2026-12-01",
            "end_date": "2026-12-18",
        },
    )
    assert bad.status_code == 422

    sc = SceneCandidate(
        provider="earth-search",
        product="sentinel-2-l2a",
        scene_id="S2_EXPLORE_1",
        acquired_at=datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc),
        native_resolution_m=10.0,
        crs="EPSG:32643",
        cloud_cover=12.0,
        assets={},
        footprint_geojson=FOOTPRINT_GEOJSON,
    )

    class StubProv:
        def search_scenes_with_meta(self, **_kw):
            return [sc], {"truncated": False, "limit_reason": None, "pages_fetched": 1}

    monkeypatch.setattr("app.analyses.EarthSearchProvider", lambda **_kw: StubProv())
    ok = user.request(
        "POST",
        "/explore/scenes/search",
        json={"geometry": SHAPE, "start_date": "2026-12-01", "end_date": "2026-12-18"},
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["items"][0]["scene_id"] == "S2_EXPLORE_1"
    assert ok.json()["items"][0]["footprint"] == FOOTPRINT_GEOJSON

    with connect(row_factory=dict_row) as conn:
        for tbl in ("farms", "boundaries", "observations", "farm_scene_discoveries", "analyses"):
            assert conn.execute(f"SELECT count(*) AS n FROM {tbl}").fetchone()["n"] == 0
