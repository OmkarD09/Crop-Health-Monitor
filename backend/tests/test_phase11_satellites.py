"""Phase 11 tests: honest 4-source provenance, authorized Bhoonidhi/EnMAP ingestion, and radar notes."""
from __future__ import annotations

import asyncio
from datetime import date, datetime, timezone
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
import httpx
import numpy as np
from psycopg import sql
from pyproj import Transformer
import pytest
import rasterio
from rasterio.transform import from_origin
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app import accounts, main
from app.database import ROOT, connect
from app.providers_extra import evaluate_enmap, evaluate_resourcesat_liss4
from app.radar import PlanetaryComputerRadarProvider, RadarScene, evaluate_sentinel1
from app.satellite import BandAsset, SceneCandidate

PASSWORD = "a memorable testing passphrase"
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}
BIG_FIELD = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.004, 19.0], [75.004, 19.004], [75.0, 19.004], [75.0, 19.0]]],
}
FARM_PAYLOAD = {
    "name": "Phase 11 Provenance Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}


def _write_geotiff_3band(path: Path, bbox_lonlat: tuple[float, float, float, float], res_m: float = 10.0) -> None:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([bbox_lonlat[0], bbox_lonlat[2]], [bbox_lonlat[1], bbox_lonlat[3]])
    ox = float(np.floor(min(xs) / res_m) * res_m - res_m * 2)
    oy = float(np.ceil(max(ys) / res_m) * res_m + res_m * 2)
    w = max(24, int(np.ceil((max(xs) - min(xs)) / res_m)) + 6)
    h = max(24, int(np.ceil((max(ys) - min(ys)) / res_m)) + 6)
    tf = from_origin(ox, oy, res_m, res_m)
    b1 = np.full((h, w), 1500, dtype=np.uint16)
    b2 = np.full((h, w), 2200, dtype=np.uint16)
    b3 = np.full((h, w), 6200, dtype=np.uint16)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        height=h,
        width=w,
        count=3,
        dtype="uint16",
        crs="EPSG:32643",
        transform=tf,
        nodata=0,
    ) as dst:
        dst.write(b1, 1)
        dst.write(b2, 2)
        dst.write(b3, 3)


def _write_s2_scene(folder: Path, *, cloudy: bool = False) -> SceneCandidate:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)
    t10 = from_origin(ox, oy, 10.0, 10.0)
    for name, val in [("B02", 2000), ("B03", 2500), ("B04", 3000), ("B08", 7000)]:
        with rasterio.open(
            folder / f"{name}.tif",
            "w",
            driver="GTiff",
            height=30,
            width=30,
            count=1,
            dtype="uint16",
            crs="EPSG:32643",
            transform=t10,
            nodata=0,
        ) as dst:
            dst.write(np.full((30, 30), val, dtype=np.uint16), 1)
    t20 = from_origin(ox, oy, 20.0, 20.0)
    for name, val in [("B05", 3500), ("B8A", 6500), ("B11", 4000)]:
        with rasterio.open(
            folder / f"{name}.tif",
            "w",
            driver="GTiff",
            height=15,
            width=15,
            count=1,
            dtype="uint16",
            crs="EPSG:32643",
            transform=t20,
            nodata=0,
        ) as dst:
            dst.write(np.full((15, 15), val, dtype=np.uint16), 1)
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
        dst.write(np.full((15, 15), 9 if cloudy else 4, dtype=np.uint8), 1)
    return SceneCandidate(
        provider="earth-search",
        product="sentinel-2-l2a",
        scene_id="S2_P11",
        acquired_at=datetime(2026, 12, 14, 5, 30, 0, tzinfo=timezone.utc),
        native_resolution_m=10.0,
        crs="EPSG:32643",
        cloud_cover=98.0 if cloudy else 2.0,
        assets={
            "blue": BandAsset("blue", str(folder / "B02.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "green": BandAsset("green", str(folder / "B03.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "red": BandAsset("red", str(folder / "B04.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "nir": BandAsset("nir", str(folder / "B08.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "rededge1": BandAsset("rededge1", str(folder / "B05.tif"), 0.0001, -0.1, 0, 20.0, "EPSG:32643"),
            "nir08": BandAsset("nir08", str(folder / "B8A.tif"), 0.0001, -0.1, 0, 20.0, "EPSG:32643"),
            "swir16": BandAsset("swir16", str(folder / "B11.tif"), 0.0001, -0.1, 0, 20.0, "EPSG:32643"),
            "scl": BandAsset("scl", str(folder / "SCL.tif"), 1.0, 0.0, 0, 20.0, "EPSG:32643"),
        },
    )


def _write_radar(folder: Path, *, mismatch_orbit: bool = False) -> list[RadarScene]:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)
    t10 = from_origin(ox, oy, 10.0, 10.0)
    specs = [
        ("S1_NEW", datetime(2026, 12, 16, 1, 0, tzinfo=timezone.utc), 136, "descending", 0.16, 0.04),
        (
            "S1_OLD",
            datetime(2026, 12, 4, 1, 0, tzinfo=timezone.utc),
            63 if mismatch_orbit else 136,
            "ascending" if mismatch_orbit else "descending",
            0.16,
            0.02,
        ),
    ]
    out: list[RadarScene] = []
    for sid, dt, orb, state, vv_v, vh_v in specs:
        for pol, val in [("vv", vv_v), ("vh", vh_v)]:
            with rasterio.open(
                folder / f"{sid}_{pol}.tif",
                "w",
                driver="GTiff",
                height=30,
                width=30,
                count=1,
                dtype="float32",
                crs="EPSG:32643",
                transform=t10,
                nodata=-32768.0,
            ) as dst:
                dst.write(np.full((30, 30), val, dtype=np.float32), 1)
        out.append(
            RadarScene(
                provider="planetary-computer",
                product="sentinel-1-rtc",
                scene_id=sid,
                acquired_at=dt,
                orbit_state=state,
                relative_orbit=orb,
                instrument_mode="IW",
                polarizations=("VV", "VH"),
                crs="EPSG:32643",
                native_resolution_m=10.0,
                vv_href=str(folder / f"{sid}_vv.tif"),
                vh_href=str(folder / f"{sid}_vh.tif"),
            )
        )
    return out


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p11_" + uuid4().hex
    with connect(autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        try:
            engine = create_engine("postgresql+psycopg://", creator=lambda: connect(name), poolclass=NullPool)
            with engine.connect() as conn:
                conn.exec_driver_sql("CREATE EXTENSION postgis")
                conn.commit()
                config = Config(str(ROOT / "backend/alembic.ini"))
                config.attributes["connection"] = conn
                command.upgrade(config, "head")
            monkeypatch.setenv("DB_NAME", name)
            monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
            accounts.attempts.clear()
            yield name
            engine.dispose()
        finally:
            admin.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))


class Client:
    def __init__(self):
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app),
            base_url="http://127.0.0.1:5174",
            headers={"origin": "http://127.0.0.1:5174"},
        )

    def request(self, method, url, **kwargs):
        return asyncio.run(self.client.request(method, "/api" + url, **kwargs))

    def register(self, name):
        r = self.request("POST", "/auth/register", json={"username": name, "display_name": "Farmer", "password": PASSWORD})
        assert r.status_code == 201, r.text
        self.client.headers["x-csrf-token"] = r.json()["csrf_token"]
        return r


def test_analysis_provenance_metadata_and_four_source_guard(database, tmp_path, monkeypatch):
    owner = Client()
    owner.register("p11_owner")
    farm_id = owner.request("POST", "/farms", json=FARM_PAYLOAD).json()["id"]

    s2_dir = tmp_path / "s2"
    s1_dir = tmp_path / "s1"
    s2_dir.mkdir(); s1_dir.mkdir()
    s2_scene = _write_s2_scene(s2_dir)
    s1_scenes = _write_radar(s1_dir)

    class StubS2:
        name = "earth-search"
        product = "sentinel-2-l2a"
        def search_scenes(self, **_kw):
            return [s2_scene]

    class StubS1(PlanetaryComputerRadarProvider):
        def search_scenes(self, *_a, **_kw):
            return s1_scenes

    monkeypatch.setenv("ENMAP_STAC_URL", "http://127.0.0.1:1/unused")
    monkeypatch.delenv("BHOONIDHI_USER_ID", raising=False)
    monkeypatch.delenv("BHOONIDHI_PASSWORD", raising=False)
    monkeypatch.delenv("DLR_EOC_USERNAME", raising=False)
    monkeypatch.delenv("DLR_EOC_PASSWORD", raising=False)
    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=StubS2(), radar_provider=StubS1(), run_extra_sources=True, **kwargs),
    )

    resp = owner.request("POST", f"/farms/{farm_id}/analyses", json={"start_date": "2026-12-01", "end_date": "2026-12-18"})
    assert resp.status_code == 202
    detail = owner.request("GET", f"/analyses/{resp.json()['id']}").json()

    assert detail["contributing_sources"] == ["sentinel-2", "sentinel-1"]
    excluded = {e["source"]: e for e in detail["excluded_sources"]}
    assert set(excluded) == {"resourcesat-2a-liss4", "enmap"}
    assert excluded["resourcesat-2a-liss4"]["status"] == "blocked"
    assert detail["four_source_combined"] is False

    for layer in detail["available_layers"]:
        assert layer["observed_at"] is not None
        assert layer["coverage_fraction"] is not None
        assert layer["quality_note"]


def test_authorized_bhoonidhi_liss4_ingestion_and_auth_rejection(tmp_path, monkeypatch):
    closed = {"type": "Polygon", "coordinates": [SHAPE["coordinates"][0] + [SHAPE["coordinates"][0][0]]]}

    monkeypatch.delenv("BHOONIDHI_USER_ID", raising=False)
    monkeypatch.delenv("BHOONIDHI_PASSWORD", raising=False)
    blocked = evaluate_resourcesat_liss4(closed, date(2026, 12, 1), date(2026, 12, 18))
    assert blocked["status"] == "blocked"
    assert blocked["reason"] == "registration_and_api_enablement_required"

    tif_path = tmp_path / "liss4.tif"
    _write_geotiff_3band(tif_path, (75.0, 19.0, 75.002, 19.002), res_m=5.8)
    tif_bytes = tif_path.read_bytes()

    monkeypatch.setenv("BHOONIDHI_USER_ID", "demo-user")
    monkeypatch.setenv("BHOONIDHI_PASSWORD", "demo-secret")

    seen_auth: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/auth/token"):
            return httpx.Response(200, json={"token": "tok-123"})
        if request.url.path.endswith("/data"):
            seen_auth.append(request.headers.get("Authorization", ""))
            return httpx.Response(200, json={
                "features": [{
                    "id": "RS2A_LISS4_001",
                    "properties": {"datetime": "2026-12-10T05:10:00Z"},
                    "assets": {"multispectral": {"href": "https://bhoonidhi.nrsc.gov.in/files/liss4.tif"}},
                }]
            })
        if request.url.path.endswith("/liss4.tif"):
            seen_auth.append(request.headers.get("Authorization", ""))
            return httpx.Response(200, content=tif_bytes)
        return httpx.Response(404)

    ok = evaluate_resourcesat_liss4(
        closed,
        date(2026, 12, 1),
        date(2026, 12, 18),
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    assert ok["status"] == "ready"
    assert ok["valid_pixels"] > 0
    assert ok["median_ndvi"] == pytest.approx((6200 - 2200) / (6200 + 2200), abs=1e-3)
    assert all(h == "Bearer tok-123" for h in seen_auth)

    bad_client = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(401)))
    rejected = evaluate_resourcesat_liss4(closed, date(2026, 12, 1), date(2026, 12, 18), client=bad_client)
    assert rejected["status"] == "blocked"
    assert rejected["reason"] == "credentials_rejected"


def test_authorized_enmap_ingestion_and_auth_rejection(tmp_path, monkeypatch):
    monkeypatch.delenv("DLR_EOC_USERNAME", raising=False)
    monkeypatch.delenv("DLR_EOC_PASSWORD", raising=False)

    tif_path = tmp_path / "enmap.tif"
    _write_geotiff_3band(tif_path, (75.0, 19.0, 75.004, 19.004), res_m=30.0)
    tif_bytes = tif_path.read_bytes()

    def stac_and_asset(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/search"):
            return httpx.Response(200, json={
                "features": [{
                    "id": "ENMAP01-TEST-L2A",
                    "properties": {"datetime": "2026-11-14T06:08:52Z", "eo:cloud_cover": 5},
                    "assets": {"spectral-image": {"href": "https://download.geoservice.dlr.de/enmap.tif"}},
                }]
            })
        if request.url.path.endswith("/enmap.tif"):
            if request.headers.get("Authorization", "").startswith("Basic "):
                return httpx.Response(200, content=tif_bytes)
            return httpx.Response(401)
        return httpx.Response(404)

    mock_http = httpx.Client(transport=httpx.MockTransport(stac_and_asset))
    blocked = evaluate_enmap(
        BIG_FIELD, date(2026, 11, 1), date(2026, 12, 1), stac_url="https://mock.enmap/v1", client=mock_http
    )
    assert blocked["status"] == "blocked"
    assert blocked["reason"] == "dlr_eoc_credentials_required"

    monkeypatch.setenv("DLR_EOC_USERNAME", "dlr-user")
    monkeypatch.setenv("DLR_EOC_PASSWORD", "dlr-pass")
    ok = evaluate_enmap(
        BIG_FIELD, date(2026, 11, 1), date(2026, 12, 1), stac_url="https://mock.enmap/v1", client=mock_http
    )
    assert ok["status"] == "ready"
    assert ok["valid_pixels"] > 0
    assert ok["median_ndvi"] == pytest.approx((2200 - 1500) / (2200 + 1500), abs=1e-3)

    def reject_asset(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/search"):
            return httpx.Response(200, json={
                "features": [{
                    "id": "ENMAP01-TEST-L2A",
                    "properties": {"datetime": "2026-11-14T06:08:52Z", "eo:cloud_cover": 5},
                    "assets": {"spectral-image": {"href": "https://download.geoservice.dlr.de/enmap.tif"}},
                }]
            })
        return httpx.Response(403)

    rejected = evaluate_enmap(
        BIG_FIELD,
        date(2026, 11, 1),
        date(2026, 12, 1),
        stac_url="https://mock.enmap/v1",
        client=httpx.Client(transport=httpx.MockTransport(reject_asset)),
    )
    assert rejected["status"] == "blocked"
    assert rejected["reason"] == "credentials_rejected"


def test_sentinel1_mismatched_geometry_explanation(tmp_path):
    closed = {"type": "Polygon", "coordinates": [SHAPE["coordinates"][0] + [SHAPE["coordinates"][0][0]]]}
    radar_dir = tmp_path / "radar_mismatch"
    radar_dir.mkdir()
    scenes = _write_radar(radar_dir, mismatch_orbit=True)

    class MismatchRadar(PlanetaryComputerRadarProvider):
        def search_scenes(self, *_a, **_kw):
            return scenes

    res = evaluate_sentinel1(closed, date(2026, 12, 1), date(2026, 12, 18), provider=MismatchRadar())
    assert res.status == "ready"
    assert len(res.layers) == 1
    assert res.layers[0].layer_key == "radar_vh_vv"
    assert "mismatched orbit" in res.summary["pair_note"].lower()
