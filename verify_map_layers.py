"""Verify Phase 11 map UX, intentional corner workflow, layers/opacity, and failure states in live browser."""
from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from uuid import uuid4

from alembic import command
from alembic.config import Config
import httpx
import numpy as np
from psycopg import sql
from pyproj import Transformer
import rasterio
from rasterio.transform import from_origin
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app.database import ROOT, connect


def _write_fixtures(tmp_dir: Path):
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([74.998, 75.004], [18.998, 19.004])
    ox = float(np.floor(min(xs) / 20.0) * 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0)

    nov_dir = tmp_dir / "nov"
    dec_dir = tmp_dir / "dec"
    s1_dir = tmp_dir / "s1"
    nov_dir.mkdir()
    dec_dir.mkdir()
    s1_dir.mkdir()

    t10 = from_origin(ox, oy, 10.0, 10.0)
    t20 = from_origin(ox, oy, 20.0, 20.0)
    h10, w10 = 80, 80
    h20, w20 = 40, 40

    # November baseline: uniformly healthy green crop (NDVI ~0.50).
    for name, val in [("B02", 2000), ("B03", 2500), ("B04", 3000), ("B08", 7000)]:
        with rasterio.open(
            nov_dir / f"{name}.tif", "w", driver="GTiff", height=h10, width=w10,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t10, nodata=0,
        ) as dst:
            dst.write(np.full((h10, w10), val, dtype=np.uint16), 1)
    for name, val in [("B05", 3500), ("B8A", 6500), ("B11", 4000)]:
        with rasterio.open(
            nov_dir / f"{name}.tif", "w", driver="GTiff", height=h20, width=w20,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t20, nodata=0,
        ) as dst:
            dst.write(np.full((h20, w20), val, dtype=np.uint16), 1)
    with rasterio.open(
        nov_dir / "SCL.tif", "w", driver="GTiff", height=h20, width=w20,
        count=1, dtype="uint8", crs="EPSG:32643", transform=t20, nodata=0,
    ) as dst:
        dst.write(np.full((h20, w20), 4, dtype=np.uint8), 1)

    # December latest: east half stressed so priority inspection zones generate automatically.
    b04 = np.full((h10, w10), 3000, dtype=np.uint16)
    b08 = np.full((h10, w10), 7000, dtype=np.uint16)
    b04[:, w10 // 2 :] = 4200
    b08[:, w10 // 2 :] = 4600
    for name, arr in [("B02", np.full((h10, w10), 2000, dtype=np.uint16)), ("B03", np.full((h10, w10), 2500, dtype=np.uint16)), ("B04", b04), ("B08", b08)]:
        with rasterio.open(
            dec_dir / f"{name}.tif", "w", driver="GTiff", height=h10, width=w10,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t10, nodata=0,
        ) as dst:
            dst.write(arr, 1)
    for name, val in [("B05", 3500), ("B8A", 6000), ("B11", 4100)]:
        with rasterio.open(
            dec_dir / f"{name}.tif", "w", driver="GTiff", height=h20, width=w20,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t20, nodata=0,
        ) as dst:
            dst.write(np.full((h20, w20), val, dtype=np.uint16), 1)
    with rasterio.open(
        dec_dir / "SCL.tif", "w", driver="GTiff", height=h20, width=w20,
        count=1, dtype="uint8", crs="EPSG:32643", transform=t20, nodata=0,
    ) as dst:
        dst.write(np.full((h20, w20), 4, dtype=np.uint8), 1)

    for tag, vv_v, vh_v in [("latest", 0.16, 0.04), ("prior", 0.16, 0.02)]:
        for pol, val in [("vv", vv_v), ("vh", vh_v)]:
            with rasterio.open(
                s1_dir / f"{tag}_{pol}.tif", "w", driver="GTiff", height=h10, width=w10,
                count=1, dtype="float32", crs="EPSG:32643", transform=t10, nodata=-32768.0,
            ) as dst:
                dst.write(np.full((h10, w10), val, dtype=np.float32), 1)

    return nov_dir, dec_dir, s1_dir


def _start_stac_mock(nov_dir: Path, dec_dir: Path, s1_dir: Path):
    def s2_assets(folder: Path):
        return {
            key: {
                "href": str(folder / fname),
                "gsd": 20 if key in {"scl", "rededge1", "nir08", "swir16"} else 10,
                "raster:bands": [{"nodata": 0} if key == "scl" else {"scale": 0.0001, "offset": -0.1, "nodata": 0}],
            }
            for key, fname in [
                ("blue", "B02.tif"), ("green", "B03.tif"), ("red", "B04.tif"), ("nir", "B08.tif"),
                ("rededge1", "B05.tif"), ("nir08", "B8A.tif"), ("swir16", "B11.tif"), ("scl", "SCL.tif"),
            ]
        }

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            cols = body.get("collections", [])
            dt_win = str(body.get("datetime", ""))

            if "sentinel-2-l2a" in cols:
                if dt_win.startswith("2025-02-"):
                    self.send_response(500)
                    self.end_headers()
                    return
                if dt_win.startswith("2025-01-"):
                    payload = {"features": []}
                elif dt_win.startswith("2026-11-"):
                    payload = {
                        "features": [{
                            "id": "S2A_NOV_BASELINE",
                            "properties": {"datetime": "2026-11-20T05:30:00Z", "eo:cloud_cover": 2.0, "proj:epsg": 32643},
                            "assets": s2_assets(nov_dir),
                        }]
                    }
                else:
                    payload = {
                        "features": [{
                            "id": "S2B_DEC_LATEST",
                            "properties": {"datetime": "2026-12-14T05:30:00Z", "eo:cloud_cover": 3.0, "proj:epsg": 32643},
                            "assets": s2_assets(dec_dir),
                        }]
                    }
            elif "sentinel-1-rtc" in cols:
                if dt_win.startswith("2025-02-"):
                    self.send_response(500)
                    self.end_headers()
                    return
                if dt_win.startswith("2025-01-"):
                    payload = {"features": []}
                else:
                    payload = {
                        "features": [
                            {
                                "id": "S1A_LATEST",
                                "properties": {
                                    "datetime": "2026-12-16T01:00:00Z",
                                    "sat:orbit_state": "descending",
                                    "sat:relative_orbit": 136,
                                    "sar:instrument_mode": "IW",
                                    "sar:polarizations": ["VV", "VH"],
                                    "proj:epsg": 32643,
                                },
                                "assets": {
                                    "vv": {"href": str(s1_dir / "latest_vv.tif"), "nodata": -32768.0},
                                    "vh": {"href": str(s1_dir / "latest_vh.tif"), "nodata": -32768.0},
                                },
                            },
                            {
                                "id": "S1A_PRIOR",
                                "properties": {
                                    "datetime": "2026-12-04T01:00:00Z",
                                    "sat:orbit_state": "descending",
                                    "sat:relative_orbit": 136,
                                    "sar:instrument_mode": "IW",
                                    "sar:polarizations": ["VV", "VH"],
                                    "proj:epsg": 32643,
                                },
                                "assets": {
                                    "vv": {"href": str(s1_dir / "prior_vv.tif"), "nodata": -32768.0},
                                    "vh": {"href": str(s1_dir / "prior_vh.tif"), "nodata": -32768.0},
                                },
                            },
                        ]
                    }
            else:
                payload = {
                    "features": [{
                        "id": "ENMAP01-MOCK-L2A",
                        "properties": {"datetime": "2026-11-14T06:08:52Z", "eo:cloud_cover": 10},
                        "assets": {},
                    }]
                }

            raw = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def main():
    for port in (8001, 5174):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))

    tmp_dir = Path(tempfile.mkdtemp(prefix="chm_p11_"))
    data_dir = tmp_dir / "data"
    data_dir.mkdir()
    nov_dir, dec_dir, s1_dir = _write_fixtures(tmp_dir)
    lab_tif = tmp_dir / "lab_sample.tif"
    with rasterio.open(
        lab_tif, "w", driver="GTiff", height=20, width=20, count=3, dtype="uint16", nodata=0
    ) as dst:
        dst.write(np.full((20, 20), 1200, dtype=np.uint16), 1)
        dst.write(np.full((20, 20), 6200, dtype=np.uint16), 2)
        dst.write(np.full((20, 20), 3000, dtype=np.uint16), 3)
    stac_server = _start_stac_mock(nov_dir, dec_dir, s1_dir)
    base_url = f"http://127.0.0.1:{stac_server.server_port}/v1"

    name = "monitor_p11_browser_" + uuid4().hex
    processes = []
    try:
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

                env = {
                    **os.environ,
                    "DB_NAME": name,
                    "DATA_DIR": str(data_dir),
                    "EARTH_SEARCH_STAC_URL": base_url,
                    "PLANETARY_COMPUTER_STAC_URL": base_url,
                    "ENMAP_STAC_URL": base_url,
                }
                env.pop("BHOONIDHI_USER_ID", None)
                env.pop("BHOONIDHI_PASSWORD", None)
                env.pop("DLR_EOC_USERNAME", None)
                env.pop("DLR_EOC_PASSWORD", None)

                with open(ROOT / "phase11-browser.log", "w") as log:
                    processes.append(
                        subprocess.Popen(
                            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8001"],
                            env=env,
                            stdout=log,
                            stderr=log,
                        )
                    )
                    processes.append(
                        subprocess.Popen(
                            ["node", "node_modules/vite/bin/vite.js"],
                            cwd=ROOT / "frontend",
                            stdout=log,
                            stderr=log,
                        )
                    )
                    with httpx.Client(timeout=3, trust_env=False) as client:
                        for _ in range(90):
                            if any(p.poll() is not None for p in processes):
                                raise RuntimeError("Server exited. Inspect phase11-browser.log.")
                            try:
                                if client.get("http://127.0.0.1:5174/api/health").status_code == 200:
                                    break
                            except httpx.HTTPError:
                                pass
                            time.sleep(0.5)
                        else:
                            raise RuntimeError("Local servers did not start.")
                    test_env = {**os.environ, "LAB_TIF_PATH": str(lab_tif)}
                    subprocess.run(["node", "tests/phase11_map_layers.mjs"], cwd=ROOT / "frontend", env=test_env, check=True)
            finally:
                for process in reversed(processes):
                    if process.poll() is None:
                        process.terminate()
                    process.wait(timeout=10)
                admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))
    finally:
        stac_server.shutdown()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
