"""Run Phase 3 browser acceptance against a disposable database and deterministic local STAC server."""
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

import httpx
from alembic import command
from alembic.config import Config
import numpy as np
from psycopg import sql
from pyproj import Transformer
import rasterio
from rasterio.transform import from_origin
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app.database import ROOT, connect


def _create_scene_files(folder: Path, *, cloudy: bool) -> dict[str, str]:
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([75.0, 75.002], [19.0, 19.002])
    origin_x = float(np.floor(min(xs) / 20.0) * 20.0 - 20.0)
    origin_y = float(np.ceil(max(ys) / 20.0) * 20.0 + 20.0)

    height, width = 30, 30
    transform_10m = from_origin(origin_x, origin_y, 10.0, 10.0)

    # Create a gradient across the field so NDVI spans sparse to dense greenness.
    col_grad = np.linspace(2200, 3800, width, dtype=np.uint16)[None, :]
    red_arr = np.broadcast_to(col_grad, (height, width)).copy()
    nir_arr = np.full((height, width), 7000, dtype=np.uint16)
    nir_arr[:, :10] = 4500
    green_arr = np.full((height, width), 2600, dtype=np.uint16)
    blue_arr = np.full((height, width), 2000, dtype=np.uint16)

    for band, arr in [("B02", blue_arr), ("B03", green_arr), ("B04", red_arr), ("B08", nir_arr)]:
        with rasterio.open(
            folder / f"{band}.tif",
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

    scl_arr = np.full((15, 15), 9 if cloudy else 4, dtype=np.uint8)
    if not cloudy:
        scl_arr[2:4, 2:4] = 9  # Partial cloud patch inside field.

    with rasterio.open(
        folder / "SCL.tif",
        "w",
        driver="GTiff",
        height=15,
        width=15,
        count=1,
        dtype="uint8",
        crs="EPSG:32643",
        transform=from_origin(origin_x, origin_y, 20.0, 20.0),
        nodata=0,
    ) as dst:
        dst.write(scl_arr, 1)

    return {
        "blue": str(folder / "B02.tif"),
        "green": str(folder / "B03.tif"),
        "red": str(folder / "B04.tif"),
        "nir": str(folder / "B08.tif"),
        "scl": str(folder / "SCL.tif"),
    }


def _start_mock_stac(clear_assets: dict[str, str], cloudy_assets: dict[str, str]):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            dt = body.get("datetime", "")
            if dt.startswith("2026-10"):
                self.send_response(503)
                self.end_headers()
                self.wfile.write(b"Upstream outage")
                return

            if dt.startswith("2026-11"):
                assets_map = cloudy_assets
                scene_id = "S2B_43QDB_20261110_0_L2A"
                obs_dt = "2026-11-10T05:30:00Z"
                cloud = 98.0
            else:
                assets_map = clear_assets
                scene_id = "S2B_43QDB_20261214_0_L2A"
                obs_dt = "2026-12-14T05:30:00Z"
                cloud = 8.0

            payload = {
                "features": [
                    {
                        "id": scene_id,
                        "properties": {"datetime": obs_dt, "eo:cloud_cover": cloud, "proj:epsg": 32643},
                        "assets": {
                            name: {
                                "href": href,
                                "gsd": 20 if name == "scl" else 10,
                                "raster:bands": [
                                    {"nodata": 0}
                                    if name == "scl"
                                    else {"scale": 0.0001, "offset": -0.1, "nodata": 0}
                                ],
                            }
                            for name, href in assets_map.items()
                        },
                    }
                ]
            }
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def main():
    for port in (8001, 5174):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))

    tmp_dir = Path(tempfile.mkdtemp(prefix="chm_p3_"))
    clear_dir = tmp_dir / "clear"
    cloudy_dir = tmp_dir / "cloudy"
    data_dir = tmp_dir / "data"
    clear_dir.mkdir()
    cloudy_dir.mkdir()
    data_dir.mkdir()

    clear_assets = _create_scene_files(clear_dir, cloudy=False)
    cloudy_assets = _create_scene_files(cloudy_dir, cloudy=True)
    stac_server = _start_mock_stac(clear_assets, cloudy_assets)
    stac_url = f"http://127.0.0.1:{stac_server.server_port}/v1"

    name = "monitor_test_" + uuid4().hex
    processes = []
    try:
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
                engine.dispose()

                env = {
                    **os.environ,
                    "DB_NAME": name,
                    "DATA_DIR": str(data_dir),
                    "EARTH_SEARCH_STAC_URL": stac_url,
                    "PLANETARY_COMPUTER_STAC_URL": "http://127.0.0.1:1/unused",
                    "ENMAP_STAC_URL": "http://127.0.0.1:1/unused",
                }
                with open(ROOT / "phase3-browser.log", "w") as log:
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
                                raise RuntimeError("Server exited. Inspect phase3-browser.log.")
                            try:
                                if client.get("http://127.0.0.1:5174/api/health").status_code == 200:
                                    break
                            except httpx.HTTPError:
                                pass
                            time.sleep(0.5)
                        else:
                            raise RuntimeError("Local servers did not start.")
                    subprocess.run(["node", "tests/phase3.mjs"], cwd=ROOT / "frontend", check=True)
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
