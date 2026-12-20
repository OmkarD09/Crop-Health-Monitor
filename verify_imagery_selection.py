"""Run live Chromium E2E checks for imagery selection, history, footprint, CSV export, and exploration."""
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

FOOTPRINT = {
    "type": "Polygon",
    "coordinates": [[[74.995, 18.995], [75.006, 18.995], [75.006, 19.006], [74.995, 19.006], [74.995, 18.995]]],
}


def _write_fixtures(tmp_dir: Path):
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    xs, ys = to_utm.transform([74.998, 75.004], [18.998, 19.004])
    ox = float(np.floor(min(xs) / 20.0) * 20.0)
    oy = float(np.ceil(max(ys) / 20.0) * 20.0)

    nov_dir = tmp_dir / "nov"
    dec_dir = tmp_dir / "dec"
    nov_dir.mkdir()
    dec_dir.mkdir()

    t10 = from_origin(ox, oy, 10.0, 10.0)
    t20 = from_origin(ox, oy, 20.0, 20.0)
    h10, w10 = 80, 80
    h20, w20 = 40, 40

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

    b04 = np.full((h10, w10), 3000, dtype=np.uint16)
    b08 = np.full((h10, w10), 7000, dtype=np.uint16)
    b04[:, w10 // 2 :] = 4200
    b08[:, w10 // 2 :] = 4600
    for name, arr in [
        ("B02", np.full((h10, w10), 2000, dtype=np.uint16)),
        ("B03", np.full((h10, w10), 2500, dtype=np.uint16)),
        ("B04", b04),
        ("B08", b08),
    ]:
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

    return nov_dir, dec_dir


def _start_stac_mock(nov_dir: Path, dec_dir: Path):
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

    nov_feat = {
        "id": "S2A_NOV_BASELINE",
        "geometry": FOOTPRINT,
        "properties": {"datetime": "2026-11-20T05:30:00Z", "eo:cloud_cover": 18.0, "proj:epsg": 32643},
        "assets": s2_assets(nov_dir),
    }
    dec_feat = {
        "id": "S2B_DEC_LATEST",
        "geometry": FOOTPRINT,
        "properties": {"datetime": "2026-12-14T05:30:00Z", "eo:cloud_cover": 7.0, "proj:epsg": 32643},
        "assets": s2_assets(dec_dir),
    }

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            cols = body.get("collections", [])
            ids = body.get("ids") or []
            dt_win = str(body.get("datetime", ""))

            if "sentinel-2-l2a" in cols:
                if "S2A_NOV_BASELINE" in ids:
                    payload = {"features": [nov_feat]}
                elif "S2B_DEC_LATEST" in ids:
                    payload = {"features": [dec_feat]}
                elif dt_win.startswith("2026-11-15"):
                    payload = {"features": [dec_feat, nov_feat]}
                elif dt_win.startswith("2026-11-"):
                    payload = {"features": [nov_feat]}
                else:
                    payload = {"features": [dec_feat]}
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


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def main():
    api_port = _free_port()
    web_port = _free_port()

    tmp_dir = Path(tempfile.mkdtemp(prefix="chm_imgsel_"))
    data_dir = tmp_dir / "data"
    data_dir.mkdir()
    nov_dir, dec_dir = _write_fixtures(tmp_dir)
    stac_server = _start_stac_mock(nov_dir, dec_dir)
    base_url = f"http://127.0.0.1:{stac_server.server_port}/v1"

    vite_cfg = tmp_dir / "vite.verify.mjs"
    fe_root = (ROOT / "frontend").as_posix()
    vite_cfg.write_text(
        f"""
import react from "{fe_root}/node_modules/@vitejs/plugin-react/dist/index.js"
import tailwindcss from "{fe_root}/node_modules/@tailwindcss/vite/dist/index.mjs"
export default {{
  plugins: [react(), tailwindcss()],
  server: {{
    host: "127.0.0.1",
    port: {web_port},
    strictPort: true,
    proxy: {{
      "/api": {{
        target: "http://127.0.0.1:{api_port}",
        configure: (proxy) => {{
          proxy.on("proxyReq", (proxyReq) => {{
            proxyReq.setHeader("origin", "http://127.0.0.1:5174");
          }});
        }},
      }},
    }},
  }},
}};
""",
        encoding="utf-8",
    )

    name = "monitor_imgsel_browser_" + uuid4().hex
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
                    "PLANETARY_COMPUTER_STAC_URL": "http://127.0.0.1:1/unused",
                    "ENMAP_STAC_URL": "http://127.0.0.1:1/unused",
                }
                env.pop("BHOONIDHI_USER_ID", None)
                env.pop("BHOONIDHI_PASSWORD", None)
                env.pop("DLR_EOC_USERNAME", None)
                env.pop("DLR_EOC_PASSWORD", None)

                with open(ROOT / "imagery-selection-browser.log", "w") as log:
                    processes.append(
                        subprocess.Popen(
                            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(api_port)],
                            env=env,
                            stdout=log,
                            stderr=log,
                        )
                    )
                    processes.append(
                        subprocess.Popen(
                            ["node", "node_modules/vite/bin/vite.js", "--config", str(vite_cfg)],
                            cwd=ROOT / "frontend",
                            stdout=log,
                            stderr=log,
                        )
                    )
                    with httpx.Client(timeout=3, trust_env=False) as client:
                        for _ in range(90):
                            if any(p.poll() is not None for p in processes):
                                raise RuntimeError("Server exited. Inspect imagery-selection-browser.log.")
                            try:
                                if client.get(f"http://127.0.0.1:{web_port}/api/health").status_code == 200:
                                    break
                            except httpx.HTTPError:
                                pass
                            time.sleep(0.5)
                        else:
                            raise RuntimeError("Local servers did not start.")
                    subprocess.run(
                        ["node", "tests/imagery_selection.mjs"],
                        cwd=ROOT / "frontend",
                        env={**os.environ, "BASE_URL": f"http://127.0.0.1:{web_port}"},
                        check=True,
                    )
            finally:
                for process in reversed(processes):
                    if process.poll() is None:
                        process.terminate()
                    process.wait(timeout=10)
                admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))
    finally:
        stac_server.shutdown()
        shutil.rmtree(tmp_dir, ignore_errors=True)
        Path(ROOT / "imagery-selection-browser.log").unlink(missing_ok=True)


if __name__ == "__main__":
    main()
