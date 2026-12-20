"""Phase 4 tests: optical indices (D01), Sentinel-1 radar (D02), LISS-IV (D03) and EnMAP (D04)."""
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
from app.geospatial import (
    STATUS_VALID,
    compute_evi,
    compute_ndmi,
    compute_ndre,
    compute_ndwi,
    compute_savi,
    process_scene_for_farm,
)
from app.providers_extra import assess_enmap_unmixed_pixels, evaluate_enmap, evaluate_resourcesat_liss4
from app.radar import (
    PlanetaryComputerRadarProvider,
    RadarScene,
    compute_radar_change_db,
    compute_radar_vh_vv_db,
    evaluate_sentinel1,
    select_compatible_pair,
)
from app.satellite import BandAsset, SceneCandidate

PASSWORD = "a memorable testing passphrase"
# ~220 m x 220 m field near (75.000, 19.000)
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}
FARM_PAYLOAD = {
    "name": "Phase 4 Multi-Source Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}


def _write_s2_full_scene(folder: Path, *, cloudy: bool = False) -> SceneCandidate:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)

    h10, w10 = 30, 30
    t10 = from_origin(ox, oy, 10.0, 10.0)
    bands_10 = {
        "B02": np.full((h10, w10), 2000, dtype=np.uint16),  # 0.10
        "B03": np.full((h10, w10), 2500, dtype=np.uint16),  # 0.15
        "B04": np.full((h10, w10), 3000, dtype=np.uint16),  # 0.20
        "B08": np.full((h10, w10), 7000, dtype=np.uint16),  # 0.60
    }
    for name, arr in bands_10.items():
        with rasterio.open(
            folder / f"{name}.tif", "w", driver="GTiff", height=h10, width=w10,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t10, nodata=0,
        ) as dst:
            dst.write(arr, 1)

    h20, w20 = 15, 15
    t20 = from_origin(ox, oy, 20.0, 20.0)
    bands_20 = {
        "B05": np.full((h20, w20), 3500, dtype=np.uint16),  # 0.25
        "B8A": np.full((h20, w20), 6500, dtype=np.uint16),  # 0.55
        "B11": np.full((h20, w20), 4000, dtype=np.uint16),  # 0.30
    }
    for name, arr in bands_20.items():
        with rasterio.open(
            folder / f"{name}.tif", "w", driver="GTiff", height=h20, width=w20,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t20, nodata=0,
        ) as dst:
            dst.write(arr, 1)

    scl_arr = np.full((h20, w20), 9 if cloudy else 4, dtype=np.uint8)
    with rasterio.open(
        folder / "SCL.tif", "w", driver="GTiff", height=h20, width=w20,
        count=1, dtype="uint8", crs="EPSG:32643", transform=t20, nodata=0,
    ) as dst:
        dst.write(scl_arr, 1)

    return SceneCandidate(
        provider="earth-search",
        product="sentinel-2-l2a",
        scene_id="S2B_43QDB_20261214_0_L2A",
        acquired_at=datetime(2026, 12, 14, 5, 30, 0, tzinfo=timezone.utc),
        native_resolution_m=10.0,
        crs="EPSG:32643",
        cloud_cover=95.0 if cloudy else 2.0,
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


def _write_radar_scenes(folder: Path) -> list[RadarScene]:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)
    t10 = from_origin(ox, oy, 10.0, 10.0)

    specs = [
        ("S1_LATEST", datetime(2026, 12, 16, 1, 0, tzinfo=timezone.utc), 0.16, 0.04),
        ("S1_PRIOR", datetime(2026, 12, 4, 1, 0, tzinfo=timezone.utc), 0.16, 0.02),
    ]
    scenes: list[RadarScene] = []
    for sid, dt, vv_val, vh_val in specs:
        for pol, val in [("vv", vv_val), ("vh", vh_val)]:
            with rasterio.open(
                folder / f"{sid}_{pol}.tif", "w", driver="GTiff", height=30, width=30,
                count=1, dtype="float32", crs="EPSG:32643", transform=t10, nodata=-32768.0,
            ) as dst:
                dst.write(np.full((30, 30), val, dtype=np.float32), 1)
        scenes.append(
            RadarScene(
                provider="planetary-computer",
                product="sentinel-1-rtc",
                scene_id=sid,
                acquired_at=dt,
                orbit_state="descending",
                relative_orbit=136,
                instrument_mode="IW",
                polarizations=("VV", "VH"),
                crs="EPSG:32643",
                native_resolution_m=10.0,
                vv_href=str(folder / f"{sid}_vv.tif"),
                vh_href=str(folder / f"{sid}_vh.tif"),
            )
        )
    return scenes


def test_optical_indices_math_and_native_resolutions(tmp_path):
    # Exact D01 formulas + zero denominator masking.
    assert compute_ndre(np.array([0.55, 0.0]), np.array([0.25, 0.0]))[0] == pytest.approx(0.375)
    assert np.isnan(compute_ndre(np.array([0.0]), np.array([0.0]))[0])
    assert compute_ndmi(np.array([0.55]), np.array([0.30]))[0] == pytest.approx(0.25 / 0.85)
    assert compute_ndwi(np.array([0.15]), np.array([0.60]))[0] == pytest.approx(-0.45 / 0.75)
    # EVI: 2.5 * (0.6 - 0.2) / (0.6 + 6*0.2 - 7.5*0.1 + 1) = 1.0 / 2.05
    assert compute_evi(np.array([0.6]), np.array([0.2]), np.array([0.1]))[0] == pytest.approx(1.0 / 2.05)
    # SAVI: 1.5 * (0.6 - 0.2) / (0.6 + 0.2 + 0.5) = 0.6 / 1.3
    assert compute_savi(np.array([0.6]), np.array([0.2]))[0] == pytest.approx(0.6 / 1.3)

    scene = _write_s2_full_scene(tmp_path)
    closed = {"type": "Polygon", "coordinates": [SHAPE["coordinates"][0] + [SHAPE["coordinates"][0][0]]]}
    res = process_scene_for_farm(scene, closed, 46619.69)
    assert res is not None
    by_key = {layer.layer_key: layer for layer in res.extra_layers}
    assert set(by_key) == {"ndwi", "evi", "savi", "ndre", "ndmi"}
    assert by_key["ndwi"].native_resolution_m == 10.0
    assert by_key["evi"].native_resolution_m == 10.0
    assert by_key["savi"].native_resolution_m == 10.0
    assert by_key["ndre"].native_resolution_m == 20.0
    assert by_key["ndmi"].native_resolution_m == 20.0
    # True 20 m grid has fewer pixels than 10 m grid.
    assert by_key["ndre"].width < res.width
    assert by_key["ndre"].stats["median"] == pytest.approx(0.375, abs=1e-3)
    assert by_key["ndmi"].stats["median"] == pytest.approx(0.25 / 0.85, abs=1e-3)


def test_sentinel1_geometry_matching_and_failures(tmp_path):
    # Cross-pol VH/VV ratio: 0.04 / 0.16 = 0.25 -> 10*log10(0.25) = -6.0206 dB.
    assert compute_radar_vh_vv_db(np.array([0.04, 0.0]), np.array([0.16, 0.16]))[0] == pytest.approx(-6.0206, abs=1e-3)
    assert np.isnan(compute_radar_vh_vv_db(np.array([0.0]), np.array([0.16]))[0])
    # Temporal change: 0.04 / 0.02 = 2 -> +3.0103 dB.
    assert compute_radar_change_db(np.array([0.04]), np.array([0.02]))[0] == pytest.approx(3.0103, abs=1e-3)

    scenes = _write_radar_scenes(tmp_path)
    mismatched = RadarScene(
        provider="planetary-computer", product="sentinel-1-rtc", scene_id="S1_ASC",
        acquired_at=datetime(2026, 12, 10, 1, 0, tzinfo=timezone.utc),
        orbit_state="ascending", relative_orbit=99, instrument_mode="IW",
        polarizations=("VV", "VH"), crs="EPSG:32643", native_resolution_m=10.0,
        vv_href="unused", vh_href="unused",
    )
    primary, baseline = select_compatible_pair([scenes[0], mismatched])
    assert primary.scene_id == "S1_LATEST" and baseline is None

    class StubRadar(PlanetaryComputerRadarProvider):
        def search_scenes(self, *_args, **_kwargs):
            return scenes

    closed = {"type": "Polygon", "coordinates": [SHAPE["coordinates"][0] + [SHAPE["coordinates"][0][0]]]}
    ok = evaluate_sentinel1(closed, date(2026, 12, 1), date(2026, 12, 18), provider=StubRadar())
    assert ok.status == "ready"
    assert {l.layer_key for l in ok.layers} == {"radar_vh_vv", "radar_change"}
    assert ok.layers[0].stats["median"] == pytest.approx(-6.0206, abs=1e-2)
    assert ok.layers[1].stats["median"] == pytest.approx(3.0103, abs=1e-2)

    empty_client = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={"features": []})))
    empty = evaluate_sentinel1(closed, date(2026, 12, 1), date(2026, 12, 18),
                               provider=PlanetaryComputerRadarProvider("https://mock.pc/v1", "https://mock.pc/sas", client=empty_client))
    assert empty.status == "no_data"

    fail_client = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(503)))
    failed = evaluate_sentinel1(closed, date(2026, 12, 1), date(2026, 12, 18),
                                provider=PlanetaryComputerRadarProvider("https://mock.pc/v1", "https://mock.pc/sas", client=fail_client))
    assert failed.status == "failed"


def test_resourcesat_and_enmap_eligibility_and_adequacy():
    closed = {"type": "Polygon", "coordinates": [SHAPE["coordinates"][0] + [SHAPE["coordinates"][0][0]]]}
    # D03: No credentials -> explicitly blocked (₹0 policy).
    liss4 = evaluate_resourcesat_liss4(closed, date(2026, 12, 1), date(2026, 12, 18))
    assert liss4["status"] == "blocked" and liss4["resolution_m"] == 5.8

    # D04: Small/narrow smallholder field (~75 m x 75 m) fails unmixed 30 m pixel check even when archive scenes exist.
    small_field = {"type": "Polygon", "coordinates": [[[75.0, 19.0], [75.0007, 19.0], [75.0007, 19.0007], [75.0, 19.0007], [75.0, 19.0]]]}
    small_check = assess_enmap_unmixed_pixels(small_field, pixel_size_m=30.0)
    assert not small_check["adequate"]

    enmap_client = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={
        "features": [{"id": "ENMAP01-TEST", "properties": {"datetime": "2026-11-14T06:08:52Z", "eo:cloud_cover": 10}}]
    })))
    small_eval = evaluate_enmap(small_field, date(2026, 11, 1), date(2026, 12, 1), stac_url="https://mock.enmap/v1", client=enmap_client)
    assert small_eval["status"] == "insufficient_pixels"

    # Larger field (~330 m x 330 m) has >= 9 pure 30 m pixels, hits DLR auth block without creds.
    big_field = {"type": "Polygon", "coordinates": [[[75.0, 19.0], [75.003, 19.0], [75.003, 19.003], [75.0, 19.003], [75.0, 19.0]]]}
    big_eval = evaluate_enmap(big_field, date(2026, 11, 1), date(2026, 12, 1), stac_url="https://mock.enmap/v1", client=enmap_client)
    assert big_eval["status"] == "blocked" and big_eval["adequacy"]["adequate"] is True

    empty_enmap = httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={"features": []})))
    assert evaluate_enmap(big_field, date(2026, 11, 1), date(2026, 12, 1), stac_url="https://mock.enmap/v1", client=empty_enmap)["status"] == "no_data"


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p4_" + uuid4().hex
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


def test_multi_source_api_and_cloudy_radar_fallback(database, tmp_path, monkeypatch):
    owner, other = Client(), Client()
    owner.register("p4_owner")
    other.register("p4_other")

    farm = owner.request("POST", "/farms", json=FARM_PAYLOAD).json()
    farm_id = farm["id"]

    clear_dir = tmp_path / "clear"
    cloudy_dir = tmp_path / "cloudy"
    radar_dir = tmp_path / "radar"
    clear_dir.mkdir(); cloudy_dir.mkdir(); radar_dir.mkdir()

    s2_clear = _write_s2_full_scene(clear_dir, cloudy=False)
    s2_cloudy = _write_s2_full_scene(cloudy_dir, cloudy=True)
    s1_scenes = _write_radar_scenes(radar_dir)

    class StubRadar(PlanetaryComputerRadarProvider):
        def search_scenes(self, *_args, **_kwargs):
            return s1_scenes

    class ClearS2:
        name = "earth-search"
        product = "sentinel-2-l2a"
        def search_scenes(self, **_kwargs):
            return [s2_clear]

    # Point EnMAP STAC at local mock so test stays 100% offline.
    monkeypatch.setenv("ENMAP_STAC_URL", "http://127.0.0.1:1/unused")
    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=ClearS2(), radar_provider=StubRadar(), run_extra_sources=True, **kwargs),
    )

    resp = owner.request("POST", f"/farms/{farm_id}/analyses", json={"start_date": "2026-12-01", "end_date": "2026-12-18"})
    assert resp.status_code == 202
    aid = resp.json()["id"]

    detail = owner.request("GET", f"/analyses/{aid}").json()
    assert detail["state"] == "ready"
    keys = {l["layer_key"] for l in detail["available_layers"]}
    assert keys == {"ndvi", "ndre", "ndmi", "ndwi", "evi", "savi", "radar_vh_vv", "radar_change"}
    assert set(detail["sources_status"]) == {"sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap"}
    assert detail["sources_status"]["sentinel-2"]["status"] == "ready"
    assert detail["sources_status"]["sentinel-1"]["status"] == "ready"
    assert detail["sources_status"]["resourcesat-2a-liss4"]["status"] == "blocked"

    # Owner can fetch 20 m NDRE and 10 m radar layers + grids; another user gets 404.
    assert owner.request("GET", f"/analyses/{aid}/layers/ndre.png").status_code == 200
    assert owner.request("GET", f"/analyses/{aid}/layers/ndre/grid").json()["pixel_size_m"] == 20.0
    assert owner.request("GET", f"/analyses/{aid}/layers/radar_change.png").status_code == 200
    assert owner.request("GET", f"/analyses/{aid}/layers/radar_change/grid").status_code == 200
    assert other.request("GET", f"/analyses/{aid}/layers/ndre.png").status_code == 404
    assert other.request("GET", f"/analyses/{aid}/layers/radar_change/grid").status_code == 404

    # Cloudy optical + working radar -> state='partial' with radar layers available and optical no_data.
    class CloudyS2:
        name = "earth-search"
        product = "sentinel-2-l2a"
        def search_scenes(self, **_kwargs):
            return [s2_cloudy]

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=CloudyS2(), radar_provider=StubRadar(), run_extra_sources=True, **kwargs),
    )
    cloudy_resp = owner.request("POST", f"/farms/{farm_id}/analyses", json={"start_date": "2026-12-01", "end_date": "2026-12-18"})
    cloudy_detail = owner.request("GET", f"/analyses/{cloudy_resp.json()['id']}").json()
    assert cloudy_detail["state"] == "partial"
    assert cloudy_detail["sources_status"]["sentinel-2"]["status"] == "no_data"
    assert cloudy_detail["sources_status"]["sentinel-1"]["status"] == "ready"
    assert {l["layer_key"] for l in cloudy_detail["available_layers"]} == {"radar_vh_vv", "radar_change"}
