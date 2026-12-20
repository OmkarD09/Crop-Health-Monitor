"""Run Phase 5 browser acceptance against a disposable database and two-date local STAC mock."""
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


def _write_scene(folder: Path, *, latest: bool) -> dict[str, str]:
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

    if latest:
        red[6:10, 6:10] = 4500
        nir[6:10, 6:10] = 4500
        red[16:20, 16:20] = 4500
        nir[16:20, 16:20] = 4500
        green[6:10, 16:20] = 5000
        nir[6:10, 16:20] = 2000

    for name, arr in [("B02", blue), ("B03", green), ("B04", red), ("B08", nir)]:
        with rasterio.open(
            folder / f"{name}.tif", "w", driver="GTiff", height=h10, width=w10,
            count=1, dtype="uint16", crs="EPSG:32643", transform=t10, nodata=0,
        ) as dst:
            dst.write(arr, 1)

    t20 = from_origin(ox, oy, 20.0, 20.0)
    scl = np.full((15, 15), 4, dtype=np.uint8)
    if latest:
        scl[10:12, 3:5] = 9
    with rasterio.open(
        folder / "SCL.tif", "w", driver="GTiff", height=15, width=15,
        count=1, dtype="uint8", crs="EPSG:32643", transform=t20, nodata=0,
    ) as dst:
        dst.write(scl, 1)

    return {
        "blue": str(folder / "B02.tif"),
        "green": str(folder / "B03.tif"),
        "red": str(folder / "B04.tif"),
        "nir": str(folder / "B08.tif"),
        "scl": str(folder / "SCL.tif"),
    }


def _start_stac_mock(nov_assets: dict[str, str], dec_assets: dict[str, str]):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            cols = body.get("collections", [])
            dt = body.get("datetime", "")

            if "sentinel-2-l2a" in cols:
                is_nov = dt.startswith("2026-11")
                assets_map = nov_assets if is_nov else dec_assets
                scene_id = "S2B_43QDB_20261120_0_L2A" if is_nov else "S2B_43QDB_20261214_0_L2A"
                obs_dt = "2026-11-20T05:30:00Z" if is_nov else "2026-12-14T05:30:00Z"
                payload = {
                    "features": [{
                        "id": scene_id,
                        "properties": {"datetime": obs_dt, "eo:cloud_cover": 4.0, "proj:epsg": 32643},
                        "assets": {
                            k: {
                                "href": v,
                                "gsd": 20 if k == "scl" else 10,
                                "raster:bands": [{"nodata": 0} if k == "scl" else {"scale": 0.0001, "offset": -0.1, "nodata": 0}],
                            }
                            for k, v in assets_map.items()
                        },
                    }]
                }
            else:
                payload = {"features": []}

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

    tmp_dir = Path(tempfile.mkdtemp(prefix="chm_p5_"))
    nov_dir = tmp_dir / "nov"
    dec_dir = tmp_dir / "dec"
    data_dir = tmp_dir / "data"
    nov_dir.mkdir(); dec_dir.mkdir(); data_dir.mkdir()

    nov_assets = _write_scene(nov_dir, latest=False)
    dec_assets = _write_scene(dec_dir, latest=True)
    stac_server = _start_stac_mock(nov_assets, dec_assets)
    base_url = f"http://127.0.0.1:{stac_server.server_port}/v1"

    name = "monitor_p5_" + uuid4().hex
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
                with open(ROOT / "phase5-browser.log", "w") as log:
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
                                raise RuntimeError("Server exited. Inspect phase5-browser.log.")
                            try:
                                if client.get("http://127.0.0.1:5174/api/health").status_code == 200:
                                    break
                            except httpx.HTTPError:
                                pass
                            time.sleep(0.5)
                        else:
                            raise RuntimeError("Local servers did not start.")
                    subprocess.run(["node", "tests/phase5.mjs"], cwd=ROOT / "frontend", check=True)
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
