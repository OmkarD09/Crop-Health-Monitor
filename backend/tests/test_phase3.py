"""Phase 3 tests: Sentinel-2 search, calibration, masking, area reconciliation and protected APIs."""
from __future__ import annotations

import asyncio
from datetime import date, datetime, timezone
import json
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

from app import accounts, analysis_service, main
from app.database import ROOT, connect
from app.geospatial import (
    STATUS_CLOUD,
    STATUS_INVALID,
    STATUS_OUTSIDE,
    STATUS_SHADOW,
    STATUS_VALID,
    calibrate_reflectance,
    compute_ndvi,
    process_scene_for_farm,
)
from app.satellite import BandAsset, EarthSearchProvider, ProviderError, SceneCandidate

PASSWORD = "a memorable testing passphrase"
# Synthetic 150 m x 150 m square near (75.000, 19.000) in WGS 84.
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.0015, 19.0], [75.0015, 19.0015], [75.0, 19.0015]]],
}
FARM_PAYLOAD = {
    "name": "Phase 3 Test Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}


def _write_synthetic_scene(
    folder: Path,
    scl_values: np.ndarray | None = None,
    red_dn: np.ndarray | None = None,
    nir_dn: np.ndarray | None = None,
) -> SceneCandidate:
    """Create local 10 m reflectance GeoTIFFs and a 20 m SCL GeoTIFF around SHAPE."""
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.0015], [19.0, 19.0015])
    # Snap origin slightly outside the polygon bounds on a clean 10 m grid.
    origin_x = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    origin_y = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)

    height, width = 24, 24  # 240 m x 240 m at 10 m
    transform_10m = from_origin(origin_x, origin_y, 10.0, 10.0)

    # With scale=0.0001 and offset=-0.1: red=0.2 -> DN=3000; nir=0.6 -> DN=7000.
    red_arr = red_dn if red_dn is not None else np.full((height, width), 3000, dtype=np.uint16)
    nir_arr = nir_dn if nir_dn is not None else np.full((height, width), 7000, dtype=np.uint16)
    green_arr = np.full((height, width), 2500, dtype=np.uint16)
    blue_arr = np.full((height, width), 2000, dtype=np.uint16)

    for name, arr in [("B02", blue_arr), ("B03", green_arr), ("B04", red_arr), ("B08", nir_arr)]:
        with rasterio.open(
            folder / f"{name}.tif",
            "w",
            driver="GTiff",
            height=height,
            width=width,
            count=1,
            dtype="uint16",
            crs="EPSG:32643",
            transform=transform_10m,
            nodata=0,
        ) as dst:
            dst.write(arr, 1)

    # 20 m SCL grid (12 x 12) covering the exact same 240 m x 240 m extent.
    scl_arr = scl_values if scl_values is not None else np.full((12, 12), 4, dtype=np.uint8)
    with rasterio.open(
        folder / "SCL.tif",
        "w",
        driver="GTiff",
        height=12,
        width=12,
        count=1,
        dtype="uint8",
        crs="EPSG:32643",
        transform=from_origin(origin_x, origin_y, 20.0, 20.0),
        nodata=0,
    ) as dst:
        dst.write(scl_arr, 1)

    assets = {
        "blue": BandAsset("blue", str(folder / "B02.tif"), scale=0.0001, offset=-0.1, nodata=0, gsd=10.0, crs="EPSG:32643"),
        "green": BandAsset("green", str(folder / "B03.tif"), scale=0.0001, offset=-0.1, nodata=0, gsd=10.0, crs="EPSG:32643"),
        "red": BandAsset("red", str(folder / "B04.tif"), scale=0.0001, offset=-0.1, nodata=0, gsd=10.0, crs="EPSG:32643"),
        "nir": BandAsset("nir", str(folder / "B08.tif"), scale=0.0001, offset=-0.1, nodata=0, gsd=10.0, crs="EPSG:32643"),
        "scl": BandAsset("scl", str(folder / "SCL.tif"), scale=1.0, offset=0.0, nodata=0, gsd=20.0, crs="EPSG:32643"),
    }
    return SceneCandidate(
        provider="earth-search",
        product="sentinel-2-l2a",
        scene_id="S2B_43QDB_20261214_0_L2A",
        acquired_at=datetime(2026, 12, 14, 5, 30, 0, tzinfo=timezone.utc),
        native_resolution_m=10.0,
        crs="EPSG:32643",
        cloud_cover=4.5,
        assets=assets,
        quality_meta={"cloud_cover_scene_pct": 4.5},
    )


def test_ndvi_calibration_and_zero_denominator():
    # Direct reflectance check: red=0.2, nir=0.6 -> NDVI=0.5.
    ndvi = compute_ndvi(np.array([0.6, 0.0]), np.array([0.2, 0.0]))
    assert ndvi[0] == pytest.approx(0.5)
    assert np.isnan(ndvi[1])

    # Calibration applied once for STAC raster:bands (scale=0.0001, offset=-0.1) and nodata=0 kept NaN.
    red, red_bad = calibrate_reflectance(np.array([3000, 0]), scale=0.0001, offset=-0.1, nodata=0)
    nir, nir_bad = calibrate_reflectance(np.array([7000, 0]), scale=0.0001, offset=-0.1, nodata=0)
    assert red[0] == pytest.approx(0.2)
    assert nir[0] == pytest.approx(0.6)
    assert bool(red_bad[1]) and np.isnan(red[1])
    assert bool(nir_bad[1]) and np.isnan(nir[1])

    # When GeoTIFF header already carries non-identity scales/offsets, STAC calibration is not doubled.
    already_scaled, _ = calibrate_reflectance(
        np.array([2000]), scale=0.0001, offset=-0.1, nodata=0, dataset_scales=(0.0001,), dataset_offsets=(0.0,)
    )
    assert already_scaled[0] == pytest.approx(0.2)


def test_geospatial_fixture_masks_clouds_and_reconciles_area(tmp_path):
    scl = np.full((12, 12), 4, dtype=np.uint8)
    # Place cloud (9) and cloud shadow (3) in part of the interior.
    scl[4:6, 4:6] = 9
    scl[6:7, 4:6] = 3

    red_dn = np.full((24, 24), 3000, dtype=np.uint16)
    nir_dn = np.full((24, 24), 7000, dtype=np.uint16)
    # Zero denominator pixel (DN=1000 -> reflectance=0.0 with offset=-0.1) inside clear area.
    red_dn[10, 14] = 1000
    nir_dn[10, 14] = 1000

    scene = _write_synthetic_scene(tmp_path, scl_values=scl, red_dn=red_dn, nir_dn=nir_dn)
    closed_shape = {"type": "Polygon", "coordinates": [SHAPE["coordinates"][0] + [SHAPE["coordinates"][0][0]]]}

    # Compute true geodesic area approximation for comparison.
    from pyproj import Geod
    geod_area = abs(Geod(ellps="WGS84").polygon_area_perimeter(*zip(*closed_shape["coordinates"][0]))[0])

    result = process_scene_for_farm(scene, closed_shape, geod_area)
    assert result is not None
    assert 0.5 < result.coverage_fraction < 1.0
    assert result.valid_area_m2 + result.unknown_area_m2 == pytest.approx(geod_area, rel=1e-9)
    assert result.reconciliation_diff_pct < 0.5
    assert result.ndvi_median == pytest.approx(0.5, abs=1e-4)
    assert result.exclusions["cloud_pixels"] > 0
    assert result.exclusions["cloud_shadow_pixels"] > 0
    assert result.exclusions["invalid_pixels"] >= 1
    assert STATUS_CLOUD in result.status_grid
    assert STATUS_SHADOW in result.status_grid
    assert STATUS_INVALID in result.status_grid
    assert STATUS_OUTSIDE in result.status_grid
    assert STATUS_VALID in result.status_grid
    # Masked pixels must never carry an NDVI value.
    for val, status in zip(result.ndvi_grid, result.status_grid):
        if status != STATUS_VALID:
            assert val is None
    assert result.visible_png.startswith(b"\x89PNG\r\n\x1a\n")
    assert result.ndvi_png.startswith(b"\x89PNG\r\n\x1a\n")


def test_earth_search_dedup_and_error_classification():
    payload = {
        "features": [
            {
                "id": "S2B_43QDB_20261214_0_L2A",
                "properties": {"datetime": "2026-12-14T05:30:00Z", "eo:cloud_cover": 12.0, "grid:code": "MGRS-43QDB"},
                "assets": {
                    "blue": {"href": "https://example.test/b02.tif", "raster:bands": [{"scale": 0.0001, "offset": -0.1, "nodata": 0}]},
                    "green": {"href": "https://example.test/b03.tif", "raster:bands": [{"scale": 0.0001, "offset": -0.1, "nodata": 0}]},
                    "red": {"href": "https://example.test/b04.tif", "raster:bands": [{"scale": 0.0001, "offset": -0.1, "nodata": 0}]},
                    "nir": {"href": "https://example.test/b08.tif", "raster:bands": [{"scale": 0.0001, "offset": -0.1, "nodata": 0}]},
                    "scl": {"href": "https://example.test/scl.tif", "raster:bands": [{"nodata": 0, "spatial_resolution": 20}]},
                },
            },
            {
                "id": "S2B_43QDB_20261214_1_L2A",
                "properties": {"datetime": "2026-12-14T05:30:00Z", "eo:cloud_cover": 12.0, "grid:code": "MGRS-43QDB"},
                "assets": {
                    "B02": {"href": "https://example.test/b02_v1.tif"},
                    "B03": {"href": "https://example.test/b03_v1.tif"},
                    "B04": {"href": "https://example.test/b04_v1.tif"},
                    "B08": {"href": "https://example.test/b08_v1.tif"},
                    "SCL": {"href": "https://example.test/scl_v1.tif"},
                },
            },
        ]
    }
    transport = httpx.MockTransport(lambda _req: httpx.Response(200, json=payload))
    provider = EarthSearchProvider(stac_url="https://mock.stac/v1", client=httpx.Client(transport=transport), max_retries=0)
    scenes = provider.search_scenes(SHAPE, date(2026, 12, 1), date(2026, 12, 18))
    assert len(scenes) == 1
    assert scenes[0].scene_id == "S2B_43QDB_20261214_1_L2A"

    failing_transport = httpx.MockTransport(lambda _req: httpx.Response(503, text="Upstream outage"))
    failing = EarthSearchProvider(stac_url="https://mock.stac/v1", client=httpx.Client(transport=failing_transport), max_retries=0)
    with pytest.raises(ProviderError) as err:
        failing.search_scenes(SHAPE, date(2026, 12, 1), date(2026, 12, 18))
    assert err.value.code == "provider_unavailable"


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_test_" + uuid4().hex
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
        response = self.request(
            "POST",
            "/auth/register",
            json={"username": name, "display_name": "Farmer", "password": PASSWORD},
        )
        assert response.status_code == 201, response.text
        self.client.headers["x-csrf-token"] = response.json()["csrf_token"]
        return response


def test_analysis_api_ownership_and_states(database, tmp_path, monkeypatch):
    owner, other = Client(), Client()
    owner.register("farmer_owner")
    other.register("farmer_other")

    farm_resp = owner.request("POST", "/farms", json=FARM_PAYLOAD)
    assert farm_resp.status_code == 201
    farm = farm_resp.json()
    farm_id = farm["id"]
    season_id = farm["seasons"][0]["id"]

    # Cross-account analysis creation must return 404.
    assert other.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={"start_date": "2026-12-01", "end_date": "2026-12-18"},
    ).status_code == 404

    # Date validation.
    assert owner.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={"start_date": "2026-12-18", "end_date": "2026-12-01"},
    ).status_code == 422

    # 1) Ready/Partial analysis using local deterministic fixture.
    scene = _write_synthetic_scene(tmp_path)

    class StubProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes(self, **_kwargs):
            return [scene]

    # Run queued job synchronously via stubbed provider in test.
    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=StubProvider(), **kwargs),
    )

    created = owner.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={"season_id": season_id, "start_date": "2026-12-01", "end_date": "2026-12-18"},
    )
    assert created.status_code == 202, created.text
    analysis_id = created.json()["id"]

    detail = owner.request("GET", f"/analyses/{analysis_id}")
    assert detail.status_code == 200
    body = detail.json()
    assert body["state"] == "ready"
    assert body["boundary_version"] == 1
    assert body["coverage_fraction"] == pytest.approx(1.0)
    assert body["ndvi_stats"]["median"] == pytest.approx(0.5, abs=1e-4)
    assert body["sources"][0]["scene_id"] == scene.scene_id
    assert body["layers"]["visible_url"].endswith("/layers/visible.png")

    # Protected layers & grid must work for owner and fail for other account / unauthenticated client.
    vis = owner.request("GET", f"/analyses/{analysis_id}/layers/visible.png")
    ndvi_png = owner.request("GET", f"/analyses/{analysis_id}/layers/ndvi.png")
    grid = owner.request("GET", f"/analyses/{analysis_id}/grid")
    assert vis.status_code == 200 and vis.content.startswith(b"\x89PNG")
    assert ndvi_png.status_code == 200 and ndvi_png.content.startswith(b"\x89PNG")
    assert grid.status_code == 200 and len(grid.json()["ndvi"]) == grid.json()["width"] * grid.json()["height"]

    anon = Client()
    assert anon.request("GET", f"/analyses/{analysis_id}").status_code == 401
    assert anon.request("GET", f"/analyses/{analysis_id}/layers/ndvi.png").status_code == 401
    assert other.request("GET", f"/analyses/{analysis_id}").status_code == 404
    assert other.request("GET", f"/analyses/{analysis_id}/layers/ndvi.png").status_code == 404
    assert other.request("GET", f"/analyses/{analysis_id}/grid").status_code == 404

    # 2) All-cloudy scene -> no_data.
    cloudy_dir = tmp_path / "cloudy"
    cloudy_dir.mkdir()
    cloudy_scene = _write_synthetic_scene(cloudy_dir, scl_values=np.full((12, 12), 9, dtype=np.uint8))

    class CloudyProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes(self, **_kwargs):
            return [cloudy_scene]

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=CloudyProvider(), **kwargs),
    )
    cloudy_resp = owner.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={"start_date": "2026-12-01", "end_date": "2026-12-18"},
    )
    assert cloudy_resp.status_code == 202
    cloudy_detail = owner.request("GET", f"/analyses/{cloudy_resp.json()['id']}").json()
    assert cloudy_detail["state"] == "no_data"
    assert cloudy_detail["coverage_fraction"] == 0.0
    assert cloudy_detail["layers"] is None

    # 3) Provider outage -> failed with safe error.
    class OutageProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes(self, **_kwargs):
            raise ProviderError("provider_unavailable", "Satellite catalog could not be reached. Please try again later.")

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(*args, provider=OutageProvider(), **kwargs),
    )
    failed_resp = owner.request(
        "POST",
        f"/farms/{farm_id}/analyses",
        json={"start_date": "2026-12-01", "end_date": "2026-12-18"},
    )
    assert failed_resp.status_code == 202
    failed_detail = owner.request("GET", f"/analyses/{failed_resp.json()['id']}").json()
    assert failed_detail["state"] == "failed"
    assert "Satellite catalog" in failed_detail["error"]

    # 4) Historical boundary preservation: updating farm to v2 leaves earlier analysis on v1.
    v2 = owner.request(
        "PUT",
        f"/farms/{farm_id}/boundary",
        json={
            "expected_version": 1,
            "boundary": {
                "type": "Polygon",
                "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
            },
        },
    )
    assert v2.status_code == 200
    assert owner.request("GET", f"/analyses/{analysis_id}").json()["boundary_version"] == 1
    assert len(owner.request("GET", f"/farms/{farm_id}/analyses").json()) == 3
