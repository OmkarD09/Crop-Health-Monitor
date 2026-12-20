"""Phase 12 tests: 30 m HLS/Landsat cloud fallback, EnMAP wavelength calibration, and GeoTIFF hyperspectral lab."""
from __future__ import annotations

import asyncio
from datetime import date, datetime, timezone
import io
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
from app.hls_optical import (
    Optical30mScene,
    PlanetaryComputerOptical30mProvider,
    classify_30m_qa_masks,
    evaluate_hls_landsat_30m,
)
from app.providers_extra import evaluate_enmap, parse_enmap_metadata_xml
from app.satellite import BandAsset, SceneCandidate

PASSWORD = "a memorable testing passphrase"
BIG_FIELD = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.004, 19.0], [75.004, 19.004], [75.0, 19.004], [75.0, 19.0]]],
}
SMALL_FIELD = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.0007, 19.0], [75.0007, 19.0007], [75.0, 19.0007], [75.0, 19.0]]],
}


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p12_" + uuid4().hex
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


def _write_hls_30m_rasters(folder: Path) -> Optical30mScene:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.004], [19.0, 19.004])
    ox = float(np.floor(min(xs) / 30.0) * 30.0 - 60.0)
    oy = float(np.ceil(max(ys) / 30.0) * 30.0 + 60.0)
    tf = from_origin(ox, oy, 30.0, 30.0)
    h, w = 24, 24

    red = np.full((h, w), 1800, dtype=np.int16)
    nir = np.full((h, w), 6200, dtype=np.int16)
    fmask = np.zeros((h, w), dtype=np.uint8)
    # Mark northern rows cloudy (bit 1) and leftmost cols shadow (bit 3).
    fmask[:6, :] = 1 << 1
    fmask[:, :4] = 1 << 3

    for fname, arr, dt, nd in [
        ("hls_red.tif", red, "int16", -9999),
        ("hls_nir.tif", nir, "int16", -9999),
        ("hls_fmask.tif", fmask, "uint8", 255),
    ]:
        with rasterio.open(
            folder / fname, "w", driver="GTiff", height=h, width=w, count=1, dtype=dt,
            crs="EPSG:32643", transform=tf, nodata=nd,
        ) as dst:
            dst.write(arr, 1)

    return Optical30mScene(
        provider="planetary-computer",
        collection="hls2-s30",
        scene_id="HLS.S30.43QDB.2026345",
        acquired_at=datetime(2026, 12, 11, 5, 30, 0, tzinfo=timezone.utc),
        crs="EPSG:32643",
        cloud_cover=15.0,
        red_asset=BandAsset("B04", str(folder / "hls_red.tif"), 0.0001, 0.0, -9999, 30.0, "EPSG:32643"),
        nir_asset=BandAsset("B8A", str(folder / "hls_nir.tif"), 0.0001, 0.0, -9999, 30.0, "EPSG:32643"),
        qa_asset=BandAsset("Fmask", str(folder / "hls_fmask.tif"), 1.0, 0.0, 255, 30.0, "EPSG:32643"),
        qa_kind="fmask",
    )


def _write_cloudy_s2(folder: Path) -> SceneCandidate:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.004], [19.0, 19.004])
    ox = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)
    t10 = from_origin(ox, oy, 10.0, 10.0)
    t20 = from_origin(ox, oy, 20.0, 20.0)
    for name, val in [("B02", 2000), ("B03", 2500), ("B04", 3000), ("B08", 7000)]:
        with rasterio.open(folder / f"{name}.tif", "w", driver="GTiff", height=60, width=60, count=1, dtype="uint16", crs="EPSG:32643", transform=t10, nodata=0) as dst:
            dst.write(np.full((60, 60), val, dtype=np.uint16), 1)
    with rasterio.open(folder / "SCL.tif", "w", driver="GTiff", height=30, width=30, count=1, dtype="uint8", crs="EPSG:32643", transform=t20, nodata=0) as dst:
        dst.write(np.full((30, 30), 9, dtype=np.uint8), 1)
    return SceneCandidate(
        provider="earth-search", product="sentinel-2-l2a", scene_id="S2_CLOUDY",
        acquired_at=datetime(2026, 12, 12, 5, 30, 0, tzinfo=timezone.utc),
        native_resolution_m=10.0, crs="EPSG:32643", cloud_cover=99.0,
        assets={
            "blue": BandAsset("blue", str(folder / "B02.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "green": BandAsset("green", str(folder / "B03.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "red": BandAsset("red", str(folder / "B04.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "nir": BandAsset("nir", str(folder / "B08.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "scl": BandAsset("scl", str(folder / "SCL.tif"), 1.0, 0.0, 0, 20.0, "EPSG:32643"),
        },
    )


def test_hls_30m_qa_masks_and_small_field_guard(tmp_path):
    qa = np.array([[0, 1 << 1, 1 << 3, 255]], dtype=np.uint8)
    cloud, shadow, snow, inv = classify_30m_qa_masks(qa, "fmask", 255)
    assert list(cloud[0]) == [False, True, False, False]
    assert list(shadow[0]) == [False, False, True, False]
    assert list(inv[0]) == [False, False, False, True]

    # Landsat QA_PIXEL cirrus (bit 2) & cloud shadow (bit 4).
    lqa = np.array([[0, 1 << 2, 1 << 4, 1 << 0]], dtype=np.uint16)
    lc, ls, _, li = classify_30m_qa_masks(lqa, "qa_pixel", None)
    assert list(lc[0]) == [False, True, False, False]
    assert list(ls[0]) == [False, False, True, False]
    assert list(li[0]) == [False, False, False, True]

    small_res = evaluate_hls_landsat_30m(SMALL_FIELD, date(2026, 12, 1), date(2026, 12, 18))
    assert small_res.status == "insufficient_pixels"
    assert small_res.summary["reason"] == "field_too_small_for_30m"


def test_hls_fallback_integration_when_sentinel2_cloudy(database, tmp_path, monkeypatch):
    owner = Client()
    owner.register("hls_farmer")
    farm_id = owner.request(
        "POST", "/farms",
        json={"name": "Cloud Backup Plot", "crop": "Cotton", "sowing_date": "2026-06-15", "boundary": BIG_FIELD},
    ).json()["id"]

    s2_dir = tmp_path / "s2c"; s2_dir.mkdir()
    hls_dir = tmp_path / "hls"; hls_dir.mkdir()
    s2_cloudy = _write_cloudy_s2(s2_dir)
    hls_scene = _write_hls_30m_rasters(hls_dir)

    class StubCloudyS2:
        name = "earth-search"
        product = "sentinel-2-l2a"
        def search_scenes(self, **_kw):
            return [s2_cloudy]

    class StubHls30m(PlanetaryComputerOptical30mProvider):
        def search_scenes(self, *_a, **_kw):
            return [hls_scene]

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, **kwargs: fn(
            *args, provider=StubCloudyS2(), optical_30m_provider=StubHls30m(), run_extra_sources=False, **kwargs
        ),
    )

    resp = owner.request(
        "POST", f"/farms/{farm_id}/analyses",
        json={"start_date": "2026-12-01", "end_date": "2026-12-18", "include_hls_fallback": True},
    )
    assert resp.status_code == 202
    detail = owner.request("GET", f"/analyses/{resp.json()['id']}").json()
    assert detail["state"] == "partial"
    assert "hls-landsat" in detail["contributing_sources"]
    assert detail["four_source_combined"] is False
    layers = {l["layer_key"]: l for l in detail["available_layers"]}
    assert "optical_30m_ndvi" in layers
    assert layers["optical_30m_ndvi"]["native_resolution_m"] == 30.0
    assert 0.0 < detail["coverage_fraction"] < 1.0
    assert detail["ndvi_stats"]["median"] == pytest.approx((6200 - 1800) / (6200 + 1800), abs=1e-2)
    assert owner.request("GET", f"/analyses/{detail['id']}/layers/optical_30m_ndvi.png").status_code == 200
    assert owner.request("GET", f"/analyses/{detail['id']}/layers/optical_30m_ndvi/grid").json()["pixel_size_m"] == 30.0


def test_enmap_wavelength_matching_from_metadata_xml(tmp_path, monkeypatch):
    xml = "<metadata>" + "".join(
        f"<wavelengthCenterOfBand>{wl}</wavelengthCenterOfBand>"
        for wl in [450.0, 550.0, 665.0, 705.0, 750.0, 860.0, 950.0, 1200.0, 1600.0, 2200.0]
    ) + "</metadata>"
    parsed = parse_enmap_metadata_xml(xml)
    assert parsed is not None and len(parsed) == 10

    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.004], [19.0, 19.004])
    ox, oy = float(np.floor(min(xs) / 30.0) * 30.0 - 60.0), float(np.ceil(max(ys) / 30.0) * 30.0 + 60.0)
    tf = from_origin(ox, oy, 30.0, 30.0)
    tif_path = tmp_path / "enmap10.tif"
    with rasterio.open(tif_path, "w", driver="GTiff", height=24, width=24, count=10, dtype="uint16", crs="EPSG:32643", transform=tf, nodata=0) as dst:
        for b in range(1, 11):
            val = 1500 if b == 3 else (6000 if b == 6 else 2000)
            dst.write(np.full((24, 24), val, dtype=np.uint16), b)
    tif_bytes = tif_path.read_bytes()

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path.endswith("/search"):
            return httpx.Response(200, json={
                "features": [{
                    "id": "ENMAP_WL_TEST",
                    "properties": {"datetime": "2026-11-14T06:08:52Z"},
                    "assets": {
                        "spectral-image": {"href": "https://mock.dlr/enmap10.tif"},
                        "metadata": {"href": "https://mock.dlr/enmap_meta.xml"},
                    },
                }]
            })
        if req.url.path.endswith("/enmap_meta.xml"):
            return httpx.Response(200, text=xml)
        if req.url.path.endswith("/enmap10.tif"):
            return httpx.Response(200, content=tif_bytes)
        return httpx.Response(404)

    monkeypatch.setenv("DLR_EOC_USERNAME", "u")
    monkeypatch.setenv("DLR_EOC_PASSWORD", "p")
    res = evaluate_enmap(
        BIG_FIELD, date(2026, 11, 1), date(2026, 12, 1), stac_url="https://mock.dlr/v1",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    assert res["status"] == "ready"
    assert res["band_mapping_mode"] == "wavelength_matched"
    assert res["red_band_index"] == 3
    assert res["nir_band_index"] == 6
    assert res["median_ndvi"] == pytest.approx((6000 - 1500) / (6000 + 1500), abs=1e-3)


def test_local_hyperspectral_lab_endpoint_and_auth(database, tmp_path):
    anon = Client()
    assert anon.request("POST", "/hyperspectral/analyze").status_code == 401

    user = Client()
    user.register("lab_user")

    # Build a 5-band cube matching ENVI .hdr wavelengths (um -> nm).
    tif_path = tmp_path / "lab.tif"
    with rasterio.open(tif_path, "w", driver="GTiff", height=24, width=24, count=5, dtype="uint16", nodata=0) as dst:
        for b, val in enumerate([1000, 1200, 2400, 3200, 6400], start=1):
            arr = np.full((24, 24), val, dtype=np.uint16)
            arr[0, 0] = val + 800
            dst.write(arr, b)

    hdr = (
        "ENVI\n"
        "wavelength units = Micrometers\n"
        "wavelength = {0.49, 0.665, 0.705, 0.78, 0.865}\n"
    ).encode("utf-8")

    resp = user.request(
        "POST",
        "/hyperspectral/analyze",
        files={
            "geotiff": ("sample.tif", tif_path.read_bytes(), "image/tiff"),
            "envi_hdr": ("sample.hdr", hdr, "text/plain"),
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["research_only"] is True
    assert body["band_selection"]["mode"] == "wavelength_matched"
    assert body["band_selection"]["red_band"] == 2
    assert body["band_selection"]["nir_band"] == 5
    assert body["band_selection"]["red_edge_band"] == 3
    assert body["ndre_stats"] is not None
    assert body["ndvi_preview_data_url"].startswith("data:image/png;base64,")
    assert len(body["pca_explained_variance_ratio"]) >= 1
    assert sum(body["kmeans_clusters"].values()) == 24 * 24

    # Invalid file payload returns 422 cleanly.
    bad = user.request("POST", "/hyperspectral/analyze", files={"geotiff": ("bad.tif", io.BytesIO(b"not a tiff"), "image/tiff")})
    assert bad.status_code == 422
