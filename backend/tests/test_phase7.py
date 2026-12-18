"""Phase 7 tests: attributed weather & outage fallback (W01), alert dedup & downtime (W02), and timeline (W03)."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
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
from app.monitoring import run_monitoring_check
from app.satellite import BandAsset, SceneCandidate
from app.weather import fetch_open_meteo

PASSWORD = "a memorable testing passphrase"
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}
FARM_PAYLOAD = {
    "name": "Phase 7 Monitoring Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}


def _write_scene(folder: Path, *, scene_id: str, acquired_at: datetime, with_drop: bool = False) -> SceneCandidate:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)

    h10, w10 = 30, 30
    t10 = from_origin(ox, oy, 10.0, 10.0)
    blue = np.full((h10, w10), 2000, dtype=np.uint16)
    green = np.full((h10, w10), 2500, dtype=np.uint16)
    red = np.full((h10, w10), 2500, dtype=np.uint16)
    nir = np.full((h10, w10), 7500, dtype=np.uint16)
    if with_drop:
        red[8:14, 8:14] = 4500
        nir[8:14, 8:14] = 4500

    for name, arr in [("B02", blue), ("B03", green), ("B04", red), ("B08", nir)]:
        with rasterio.open(
            folder / f"{name}.tif", "w", driver="GTiff", height=h10, width=w10,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t10, nodata=0,
        ) as dst:
            dst.write(arr, 1)

    t20 = from_origin(ox, oy, 20.0, 20.0)
    with rasterio.open(
        folder / "SCL.tif", "w", driver="GTiff", height=15, width=15,
        count=1, dtype="uint8", crs="EPSG:32643", transform=t20, nodata=0,
    ) as dst:
        dst.write(np.full((15, 15), 4, dtype=np.uint8), 1)

    return SceneCandidate(
        provider="earth-search",
        product="sentinel-2-l2a",
        scene_id=scene_id,
        acquired_at=acquired_at,
        native_resolution_m=10.0,
        crs="EPSG:32643",
        cloud_cover=3.0,
        assets={
            "blue": BandAsset("blue", str(folder / "B02.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "green": BandAsset("green", str(folder / "B03.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "red": BandAsset("red", str(folder / "B04.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "nir": BandAsset("nir", str(folder / "B08.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "scl": BandAsset("scl", str(folder / "SCL.tif"), 1.0, 0.0, 0, 20.0, "EPSG:32643"),
        },
    )


def test_w01_open_meteo_parsing_and_observation_forecast_split():
    today = datetime.now(timezone.utc).date()
    dates = [(today - timedelta(days=1)).isoformat(), today.isoformat(), (today + timedelta(days=1)).isoformat()]
    payload = {
        "latitude": 19.01,
        "longitude": 75.0,
        "daily_units": {"temperature_2m_max": "°C", "temperature_2m_min": "°C", "precipitation_sum": "mm", "et0_fao_evapotranspiration": "mm"},
        "daily": {
            "time": dates,
            "temperature_2m_max": [31.5, 32.0, 33.1],
            "temperature_2m_min": [18.0, 18.4, 19.0],
            "precipitation_sum": [2.4, 0.0, 5.1],
            "et0_fao_evapotranspiration": [4.1, 4.3, 4.5],
        },
    }
    client = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json=payload)))
    res = fetch_open_meteo(19.0, 75.0, base_url="https://mock.meteo/v1/forecast", client=client, max_retries=0)
    assert res["provider"] == "open-meteo"
    assert res["location_precision_km"] == 11.0
    assert [d["kind"] for d in res["daily"]] == ["observation", "observation", "forecast"]
    assert res["units"]["precipitation_sum"] == "mm"


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p7_" + uuid4().hex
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
            monkeypatch.setenv("ENMAP_STAC_URL", "http://127.0.0.1:1/unused")
            monkeypatch.setenv("OPEN_METEO_URL", "http://127.0.0.1:1/unused")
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


def test_alert_deduplication_downtime_and_timeline_separation(database, tmp_path, monkeypatch):
    owner, other = Client(), Client()
    owner.register("p7_owner")
    other.register("p7_other")

    farm = owner.request("POST", "/farms", json=FARM_PAYLOAD).json()
    farm_id = farm["id"]
    season_id = farm["seasons"][0]["id"]

    base_dir = tmp_path / "base"
    latest_dir = tmp_path / "latest"
    base_dir.mkdir(); latest_dir.mkdir()
    s2_base = _write_scene(base_dir, scene_id="S2_P7_BASE", acquired_at=datetime(2026, 11, 20, 5, 30, tzinfo=timezone.utc), with_drop=False)
    s2_latest = _write_scene(latest_dir, scene_id="S2_P7_LATEST", acquired_at=datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc), with_drop=True)

    # 1) Create baseline + process the SAME latest scene TWICE -> must produce only ONE alert!
    for scene, s_dt, e_dt in [
        (s2_base, "2026-11-15", "2026-11-25"),
        (s2_latest, "2026-12-10", "2026-12-18"),
        (s2_latest, "2026-12-11", "2026-12-18"),
    ]:
        class StubS2:
            name = "earth-search"; product = "sentinel-2-l2a"
            def search_scenes(self, _s=scene, **_kwargs): return [_s]
        monkeypatch.setattr(
            "app.analyses.BackgroundTasks.add_task",
            lambda self, fn, *args, _p=StubS2(), **kwargs: fn(*args, provider=_p, run_extra_sources=False, **kwargs),
        )
        r = owner.request("POST", f"/farms/{farm_id}/analyses", json={"season_id": season_id, "start_date": s_dt, "end_date": e_dt})
        assert r.status_code == 202
        last_analysis_id = r.json()["id"]

    timeline_init = owner.request("GET", f"/farms/{farm_id}/timeline").json()
    assert len(timeline_init["alerts"]) == 1  # Deduplicated across both runs of S2_P7_LATEST!
    alert_id = timeline_init["alerts"][0]["id"]

    # Acknowledge alert.
    ack = owner.request("PATCH", f"/alerts/{alert_id}/acknowledge")
    assert ack.status_code == 200 and ack.json()["acknowledged"] is True

    # 2) Weather outage does NOT break map/zones and monitoring logs downtime + recovery.
    weather_down = owner.request("GET", f"/farms/{farm_id}/weather").json()
    assert weather_down["status"] == "unavailable"
    assert owner.request("GET", f"/analyses/{last_analysis_id}/zones").status_code == 200

    # Simulate a successful check, then an offline check, verifying visible downtime & last_successful_check.
    today = datetime.now(timezone.utc).date().isoformat()
    ok_meteo = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={
        "latitude": 19.01, "longitude": 75.0,
        "daily_units": {"temperature_2m_max": "°C", "temperature_2m_min": "°C", "precipitation_sum": "mm", "et0_fao_evapotranspiration": "mm"},
        "daily": {"time": [today], "temperature_2m_max": [30.0], "temperature_2m_min": [18.0], "precipitation_sum": [1.2], "et0_fao_evapotranspiration": [4.0]},
    })))

    class OkSat:
        name = "earth-search"; product = "sentinel-2-l2a"
        def search_scenes(self, **_kwargs): return []

    with connect(row_factory=dict_row) as conn:
        ok_res = run_monitoring_check(conn, farm_id, weather_client=ok_meteo, satellite_provider=OkSat())
        assert ok_res["monitoring"]["latest_check"]["status"] == "ok"
        assert ok_res["monitoring"]["last_successful_check"] is not None

        # Now run an offline check -> downtime_active is True, but last_successful_check remains visible!
        down_res = run_monitoring_check(conn, farm_id, check_satellite_catalog=True,
                                        satellite_provider=type("DownSat", (), {"search_scenes": lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("STAC offline"))})())
        assert down_res["monitoring"]["downtime_active"] is True
        assert down_res["monitoring"]["last_successful_check"] is not None
        assert len(down_res["monitoring"]["offline_gaps"]) >= 1

    # Cached weather still serves gracefully even when live refresh fails.
    cached_weather = owner.request("GET", f"/farms/{farm_id}/weather").json()
    assert cached_weather["status"] == "available" and cached_weather["cached"] is True

    # 3) Completed visit & measured recovery appear as SEPARATE events on timeline.
    visit = owner.request("POST", f"/farms/{farm_id}/inspections", json={
        "analysis_id": last_analysis_id,
        "patch_label": "Check first #1",
        "findings": "Observed dry soil on east edge.",
        "condition_tag": "water_stress",
    }).json()
    owner.request("PATCH", f"/inspections/{visit['id']}", json={"recovery_status": "improving"})

    timeline = owner.request("GET", f"/farms/{farm_id}/timeline").json()
    kinds = [e["kind"] for e in timeline["events"]]
    assert "alert" in kinds
    assert "visit" in kinds
    assert "recovery" in kinds
    assert "measurement" in kinds

    # 4) Cross-account isolation.
    for path in [f"/farms/{farm_id}/weather", f"/farms/{farm_id}/monitoring", f"/farms/{farm_id}/timeline"]:
        assert other.request("GET", path).status_code == 404
    assert other.request("POST", f"/farms/{farm_id}/monitoring/check").status_code == 404
    assert other.request("PATCH", f"/alerts/{alert_id}/acknowledge").status_code == 404
