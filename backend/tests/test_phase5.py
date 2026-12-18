"""Phase 5 tests: rule baseline (Z01), clipped disconnected zones & water overlay (Z02), and farmer visits (Z03)."""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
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
from shapely.geometry import shape
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app import accounts, main
from app.database import ROOT, connect
from app.radar import PlanetaryComputerRadarProvider, RadarScene
from app.satellite import BandAsset, SceneCandidate
from app.zones import evaluate_rule_context

PASSWORD = "a memorable testing passphrase"
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}
FARM_PAYLOAD = {
    "name": "Phase 5 Inspection Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}


def _write_s2_grid(
    folder: Path,
    *,
    scene_id: str,
    acquired_at: datetime,
    two_decline_patches: bool = False,
    water_patch: bool = False,
    cloud_patch: bool = False,
) -> SceneCandidate:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)

    h10, w10 = 30, 30
    t10 = from_origin(ox, oy, 10.0, 10.0)
    blue = np.full((h10, w10), 2000, dtype=np.uint16)   # 0.10
    green = np.full((h10, w10), 2500, dtype=np.uint16)  # 0.15
    red = np.full((h10, w10), 2500, dtype=np.uint16)    # 0.15
    nir = np.full((h10, w10), 7500, dtype=np.uint16)    # 0.65 -> NDVI ~ 0.625

    if two_decline_patches:
        # Two disconnected decline patches inside the 30x30 field window (polygon sits ~cols 4..24, rows 4..24).
        red[6:10, 6:10] = 4500    # 0.35
        nir[6:10, 6:10] = 4500    # 0.35 -> NDVI = 0.0 (delta ~ -0.625)
        red[16:20, 16:20] = 4500
        nir[16:20, 16:20] = 4500

    if water_patch:
        # High NDWI patch: green=0.40 (DN=5000), nir=0.10 (DN=2000) -> NDWI = +0.60
        green[6:10, 16:20] = 5000
        nir[6:10, 16:20] = 2000

    for name, arr in [("B02", blue), ("B03", green), ("B04", red), ("B08", nir)]:
        with rasterio.open(
            folder / f"{name}.tif", "w", driver="GTiff", height=h10, width=w10,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t10, nodata=0,
        ) as dst:
            dst.write(arr, 1)

    h20, w20 = 15, 15
    t20 = from_origin(ox, oy, 20.0, 20.0)
    scl = np.full((h20, w20), 4, dtype=np.uint8)
    if cloud_patch:
        scl[10:12, 3:5] = 9  # cloud patch inside field
    with rasterio.open(
        folder / "SCL.tif", "w", driver="GTiff", height=h20, width=w20,
        count=1, dtype="uint8", crs="EPSG:32643", transform=t20, nodata=0,
    ) as dst:
        dst.write(scl, 1)

    return SceneCandidate(
        provider="earth-search",
        product="sentinel-2-l2a",
        scene_id=scene_id,
        acquired_at=acquired_at,
        native_resolution_m=10.0,
        crs="EPSG:32643",
        cloud_cover=4.0,
        assets={
            "blue": BandAsset("blue", str(folder / "B02.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "green": BandAsset("green", str(folder / "B03.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "red": BandAsset("red", str(folder / "B04.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "nir": BandAsset("nir", str(folder / "B08.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "scl": BandAsset("scl", str(folder / "SCL.tif"), 1.0, 0.0, 0, 20.0, "EPSG:32643"),
        },
    )


def _write_radar_pair(folder: Path) -> list[RadarScene]:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)
    t10 = from_origin(ox, oy, 10.0, 10.0)
    scenes = []
    for sid, dt, vh_v in [
        ("S1_P5_LATEST", datetime(2026, 12, 13, 1, 0, tzinfo=timezone.utc), 0.02),
        ("S1_P5_PRIOR", datetime(2026, 11, 21, 1, 0, tzinfo=timezone.utc), 0.04),
    ]:
        for pol, val in [("vv", 0.16), ("vh", vh_v)]:
            with rasterio.open(
                folder / f"{sid}_{pol}.tif", "w", driver="GTiff", height=30, width=30,
                count=1, dtype="float32", crs="EPSG:32643", transform=t10, nodata=-32768.0,
            ) as dst:
                dst.write(np.full((30, 30), val, dtype=np.float32), 1)
        scenes.append(
            RadarScene(
                provider="planetary-computer", product="sentinel-1-rtc", scene_id=sid,
                acquired_at=dt, orbit_state="descending", relative_orbit=136,
                instrument_mode="IW", polarizations=("VV", "VH"), crs="EPSG:32643",
                native_resolution_m=10.0,
                vv_href=str(folder / f"{sid}_vv.tif"),
                vh_href=str(folder / f"{sid}_vh.tif"),
            )
        )
    return scenes


def test_z01_rule_baseline_withholding_and_downgrades():
    t2 = datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc)
    t1 = datetime(2026, 11, 20, 5, 30, tzinfo=timezone.utc)

    ok = evaluate_rule_context(
        latest_obs_at=t2, baseline_obs_at=t1, latest_coverage=0.9, baseline_coverage=0.9,
        same_boundary=True, same_season=True,
        radar_obs_at=datetime(2026, 12, 13, 1, 0, tzinfo=timezone.utc), radar_change_median=-3.0,
    )
    assert ok["confidence"] == "high" and not ok["withhold_all"] and not ok["downgrade_high_priority"]
    assert ok["independent_sources"] == ["sentinel-2", "sentinel-1"]

    # Too few days apart -> withhold all decline zones.
    too_close = evaluate_rule_context(
        latest_obs_at=t2, baseline_obs_at=datetime(2026, 12, 13, 5, 30, tzinfo=timezone.utc),
        latest_coverage=0.95, baseline_coverage=0.95, same_boundary=True, same_season=True,
    )
    assert too_close["withhold_all"] is True

    # Low coverage (< 50%) -> withhold all decline zones.
    low_cov = evaluate_rule_context(
        latest_obs_at=t2, baseline_obs_at=t1,
        latest_coverage=0.40, baseline_coverage=0.95, same_boundary=True, same_season=True,
    )
    assert low_cov["withhold_all"] is True

    # Stale baseline (> 45 days) -> downgrade high-priority alerts to watch.
    stale = evaluate_rule_context(
        latest_obs_at=t2, baseline_obs_at=datetime(2026, 10, 1, 5, 30, tzinfo=timezone.utc),
        latest_coverage=0.95, baseline_coverage=0.95, same_boundary=True, same_season=True,
    )
    assert not stale["withhold_all"] and stale["downgrade_high_priority"] is True

    # Removing sentinel-2 optical leaves radar alone insufficient for vegetation decline.
    no_opt = evaluate_rule_context(
        latest_obs_at=t2, baseline_obs_at=t1, latest_coverage=0.95, baseline_coverage=0.95,
        same_boundary=True, same_season=True,
        radar_obs_at=t2, radar_change_median=-3.0, exclude_sources={"sentinel-2"},
    )
    assert no_opt["withhold_all"] is True and no_opt["confidence"] == "insufficient"


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p5_" + uuid4().hex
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


def test_zones_disconnected_patches_reconciliation_and_visits(database, tmp_path, monkeypatch):
    owner, other = Client(), Client()
    owner.register("p5_owner")
    other.register("p5_other")

    farm = owner.request("POST", "/farms", json=FARM_PAYLOAD).json()
    farm_id = farm["id"]
    season_id = farm["seasons"][0]["id"]
    field_area_m2 = float(farm["area_m2"])

    base_dir = tmp_path / "base"
    latest_dir = tmp_path / "latest"
    radar_dir = tmp_path / "radar"
    base_dir.mkdir(); latest_dir.mkdir(); radar_dir.mkdir()

    s2_base = _write_s2_grid(base_dir, scene_id="S2_BASE", acquired_at=datetime(2026, 11, 20, 5, 30, tzinfo=timezone.utc))
    s2_latest = _write_s2_grid(
        latest_dir, scene_id="S2_LATEST", acquired_at=datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc),
        two_decline_patches=True, water_patch=True, cloud_patch=True,
    )
    s1_scenes = _write_radar_pair(radar_dir)

    class StubRadar(PlanetaryComputerRadarProvider):
        def search_scenes(self, *_args, **_kwargs):
            return s1_scenes

    monkeypatch.setenv("ENMAP_STAC_URL", "http://127.0.0.1:1/unused")

    # 1) Create baseline analysis (2026-11-20) -> single date yields insufficient_data.
    class BaseS2:
        name = "earth-search"; product = "sentinel-2-l2a"
        def search_scenes(self, **_kwargs): return [s2_base]

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=BaseS2(), radar_provider=StubRadar(), run_extra_sources=True, **kwargs),
    )
    base_resp = owner.request("POST", f"/farms/{farm_id}/analyses", json={"season_id": season_id, "start_date": "2026-11-15", "end_date": "2026-11-25"})
    base_id = base_resp.json()["id"]
    base_zones = owner.request("GET", f"/analyses/{base_id}/zones").json()
    assert len(base_zones["zones"]) == 1 and base_zones["zones"][0]["zone_class"] == "insufficient_data"

    # 2) Create latest analysis (2026-12-14) -> auto-compares against baseline!
    class LatestS2:
        name = "earth-search"; product = "sentinel-2-l2a"
        def search_scenes(self, **_kwargs): return [s2_latest]

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=LatestS2(), radar_provider=StubRadar(), run_extra_sources=True, **kwargs),
    )
    latest_resp = owner.request("POST", f"/farms/{farm_id}/analyses", json={"season_id": season_id, "start_date": "2026-12-10", "end_date": "2026-12-18"})
    latest_id = latest_resp.json()["id"]

    zones_payload = owner.request("GET", f"/analyses/{latest_id}/zones").json()
    assert zones_payload["baseline_analysis_id"] == base_id
    all_zones = zones_payload["zones"]
    priority = [z for z in all_zones if not z["is_overlay"]]
    water = [z for z in all_zones if z["is_overlay"]]

    check_first = [z for z in priority if z["zone_class"] == "check_first"]
    assert len(check_first) >= 2  # Two disconnected decline patches preserved separately!
    assert any(z["zone_class"] == "insufficient_data" for z in priority)
    assert len(water) == 1 and water[0]["zone_class"] == "possible_water"

    # Non-overlapping check + area reconciliation without double-counting water overlay.
    geoms = [shape(z["geometry"]) for z in priority]
    for i in range(len(geoms)):
        for j in range(i + 1, len(geoms)):
            assert geoms[i].intersection(geoms[j]).area < 1e-10
    sum_priority_area = sum(z["area_m2"] for z in priority)
    assert sum_priority_area == pytest.approx(field_area_m2, rel=0.005)
    assert zones_payload["comparison_summary"]["reconciled_total_m2"] == pytest.approx(field_area_m2, rel=0.005)
    assert zones_payload["comparison_summary"]["water_overlay_m2"] > 0

    # Traceable evidence & next step on priority patch.
    ev = check_first[0]["evidence"]
    assert ev["latest_date"] and ev["baseline_date"] and ev["delta_ndvi_mean"] < -0.18
    assert "Walk to this patch first" in ev["next_step"]

    # 3) Exit criterion: remove a source and verify defensible fallback / insufficient evidence.
    no_radar = owner.request(
        "POST", f"/analyses/{latest_id}/zones", json={"baseline_analysis_id": base_id, "exclude_sources": ["sentinel-1"]}
    ).json()
    assert no_radar["comparison_summary"]["confidence"] == "moderate"
    assert any(z["zone_class"] == "check_first" for z in no_radar["zones"])

    no_optical = owner.request(
        "POST", f"/analyses/{latest_id}/zones", json={"baseline_analysis_id": base_id, "exclude_sources": ["sentinel-2"]}
    ).json()
    assert no_optical["comparison_summary"]["withhold_all"] is True
    assert all(z["zone_class"] == "insufficient_data" for z in no_optical["zones"])

    # Restore full zones before logging visit.
    restored = owner.request("POST", f"/analyses/{latest_id}/zones", json={"baseline_analysis_id": base_id}).json()
    patch_id = next(z["id"] for z in restored["zones"] if z["zone_class"] == "check_first")

    # 4) Z03 Farmer visits saved independently of subsequent measurements + owner isolation.
    visit = owner.request(
        "POST",
        f"/farms/{farm_id}/inspections",
        json={
            "analysis_id": latest_id,
            "zone_id": patch_id,
            "patch_label": "Check first #1",
            "findings": "Leaves wilting near east bund; soil cracked.",
            "condition_tag": "water_stress",
            "follow_up": "Irrigate east strip and recheck.",
        },
    )
    assert visit.status_code == 201, visit.text
    visit_id = visit.json()["id"]
    assert visit.json()["recovery_status"] == "pending_recheck"

    updated_visit = owner.request("PATCH", f"/inspections/{visit_id}", json={"recovery_status": "improving"})
    assert updated_visit.status_code == 200
    assert updated_visit.json()["recovery_status"] == "improving"
    assert updated_visit.json()["findings"] == "Leaves wilting near east bund; soil cracked."

    # Deleting the analysis preserves the farmer's recorded visit.
    with connect() as conn:
        conn.execute("DELETE FROM analyses WHERE id = %s", (latest_id,))
    visits = owner.request("GET", f"/farms/{farm_id}/inspections").json()
    assert len(visits) == 1 and visits[0]["id"] == visit_id and visits[0]["analysis_id"] is None

    # Cross-account isolation.
    assert other.request("GET", f"/analyses/{base_id}/zones").status_code == 404
    assert other.request("GET", f"/farms/{farm_id}/inspections").status_code == 404
    assert other.request("POST", f"/farms/{farm_id}/inspections", json={"findings": "Unauthorized"}).status_code == 404
    assert other.request("PATCH", f"/inspections/{visit_id}", json={"recovery_status": "stable"}).status_code == 404
