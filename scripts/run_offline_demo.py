"""Self-contained offline demonstration using redacted synthetic data and mock STAC/Open-Meteo endpoints."""
from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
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

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))

from app.database import connect  # noqa: E402


def _write_synthetic_scene(folder: Path, *, with_drop: bool) -> dict[str, str]:
    folder.mkdir(parents=True, exist_ok=True)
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

    return {
        "blue": str(folder / "B02.tif"),
        "green": str(folder / "B03.tif"),
        "red": str(folder / "B04.tif"),
        "nir": str(folder / "B08.tif"),
        "scl": str(folder / "SCL.tif"),
    }


def _start_offline_mocks(fixture: dict, base_assets: dict[str, str], latest_assets: dict[str, str]):
    today = datetime.now(timezone.utc).date()
    dates = [(today + timedelta(days=offset)).isoformat() for offset in range(-2, 3)]
    base_meta = fixture["scenes"]["baseline"]
    latest_meta = fixture["scenes"]["latest"]

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def do_GET(self):
            payload = {
                "latitude": 19.01,
                "longitude": 75.0,
                "daily_units": {
                    "temperature_2m_max": "°C",
                    "temperature_2m_min": "°C",
                    "precipitation_sum": "mm",
                    "et0_fao_evapotranspiration": "mm",
                },
                "daily": {
                    "time": dates,
                    "temperature_2m_max": [30.0, 31.0, 31.5, 32.0, 33.0],
                    "temperature_2m_min": [18.0, 18.2, 18.5, 19.0, 19.1],
                    "precipitation_sum": [0.0, 4.2, 0.0, 1.5, 6.0],
                    "et0_fao_evapotranspiration": [4.0, 4.1, 4.2, 4.4, 4.3],
                },
            }
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            cols = body.get("collections", [])
            dt = body.get("datetime", "")
            if "sentinel-2-l2a" in cols and not dt.startswith(today.isoformat()):
                is_nov = dt.startswith("2026-11")
                assets_map = base_assets if is_nov else latest_assets
                scene_id = base_meta["scene_id"] if is_nov else latest_meta["scene_id"]
                obs_dt = base_meta["acquired_at"] if is_nov else latest_meta["acquired_at"]
                payload = {
                    "features": [{
                        "id": scene_id,
                        "properties": {"datetime": obs_dt, "eo:cloud_cover": 2.5, "proj:epsg": 32643},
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


def seed_offline_demo(base_url: str, fixture: dict) -> dict[str, str]:
    """Populate a redacted demo account, farm, analyses, alerts, visit, and validation sample via live HTTP API."""
    acct = fixture["account"]
    farm_in = fixture["farm"]
    scenes = fixture["scenes"]
    visit_in = fixture["sample_visit"]
    val_in = fixture["sample_validation"]

    with httpx.Client(base_url=base_url, timeout=20, trust_env=False, headers={"Origin": base_url}) as client:
        reg = client.post(
            "/api/auth/register",
            json={
                "username": acct["username"],
                "display_name": acct["display_name"],
                "password": acct["password"],
            },
        )
        assert reg.status_code == 201, reg.text
        csrf = reg.json()["csrf_token"]
        headers = {"X-CSRF-Token": csrf}

        farm_res = client.post(
            "/api/farms",
            json={
                "name": farm_in["name"],
                "crop": farm_in["crop"],
                "sowing_date": farm_in["sowing_date"],
                "boundary": farm_in["boundary"],
            },
            headers=headers,
        )
        assert farm_res.status_code == 201, farm_res.text
        farm = farm_res.json()
        farm_id = farm["id"]
        season_id = farm["seasons"][0]["id"]

        client.patch(
            f"/api/farms/{farm_id}/validation-settings",
            json={
                "split_role": farm_in["split_role"],
                "consent_recorded": farm_in["consent_recorded"],
                "consent_note": farm_in["consent_note"],
            },
            headers=headers,
        ).raise_for_status()

        latest_analysis_id = None
        for key in ("baseline", "latest"):
            sc = scenes[key]
            queued = client.post(
                f"/api/farms/{farm_id}/analyses",
                json={"season_id": season_id, "start_date": sc["start_date"], "end_date": sc["end_date"]},
                headers=headers,
            )
            assert queued.status_code == 202, queued.text
            aid = queued.json()["id"]
            latest_analysis_id = aid
            for _ in range(60):
                st = client.get(f"/api/analyses/{aid}").json()
                if st["state"] in {"ready", "partial", "no_data", "failed"}:
                    assert st["state"] in {"ready", "partial"}, st
                    break
                time.sleep(0.25)
            else:
                raise RuntimeError(f"Offline analysis {aid} timed out.")

        client.post(f"/api/farms/{farm_id}/monitoring/check", headers=headers).raise_for_status()

        vis = client.post(
            f"/api/farms/{farm_id}/inspections",
            json={
                "analysis_id": latest_analysis_id,
                "patch_label": visit_in["patch_label"],
                "findings": visit_in["findings"],
                "condition_tag": visit_in["condition_tag"],
                "follow_up": visit_in["follow_up"],
            },
            headers=headers,
        )
        assert vis.status_code == 201, vis.text
        client.patch(
            f"/api/inspections/{vis.json()['id']}",
            json={"recovery_status": visit_in["recovery_status"]},
            headers=headers,
        ).raise_for_status()

        client.post(
            f"/api/farms/{farm_id}/validation-samples",
            json={
                "season_id": season_id,
                "analysis_id": latest_analysis_id,
                "consent_granted": True,
                "sample_group": val_in["sample_group"],
                "predicted_flagged": val_in["predicted_flagged"],
                "scene_date": scenes["latest"]["acquired_at"][:10],
                "visit_date": datetime.now(timezone.utc).date().isoformat(),
                "crop_stage": val_in["crop_stage"],
                "ground_outcome": val_in["ground_outcome"],
                "notes": val_in["notes"],
            },
            headers=headers,
        ).raise_for_status()

        ask = client.post(
            f"/api/analyses/{latest_analysis_id}/ask",
            json={"language": "en", "question": "Where should I walk first?", "compare_candidates": False},
            headers=headers,
        )
        assert ask.status_code == 200, ask.text

        tl = client.get(f"/api/farms/{farm_id}/timeline?lang=en").json()
        rep = client.get("/api/validation/report").json()
        return {
            "farm_id": farm_id,
            "analysis_id": str(latest_analysis_id),
            "alerts_count": str(len(tl["alerts"])),
            "release_classification": rep["release_classification"],
            "answer_preview": ask.json()["answer"][:90],
        }


def main():
    parser = argparse.ArgumentParser(description="Run redacted offline Crop Health Monitor demo.")
    parser.add_argument("--smoke-check", action="store_true", help="Seed offline demo, verify endpoints, and exit cleanly.")
    args = parser.parse_args()

    for port in (8001, 5174):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))

    fixture = json.loads((ROOT / "samples/redacted_demo.json").read_text(encoding="utf-8"))
    tmp_dir = Path(tempfile.mkdtemp(prefix="chm_demo_"))
    base_dir = tmp_dir / "base"
    latest_dir = tmp_dir / "latest"
    data_dir = tmp_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    mock_server = _start_offline_mocks(
        fixture,
        _write_synthetic_scene(base_dir, with_drop=False),
        _write_synthetic_scene(latest_dir, with_drop=True),
    )
    stac_url = f"http://127.0.0.1:{mock_server.server_port}/v1"
    meteo_url = f"http://127.0.0.1:{mock_server.server_port}/meteo"

    db_name = "monitor_demo_" + uuid4().hex
    processes = []
    try:
        with connect(autocommit=True) as admin:
            admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(db_name)))
            try:
                engine = create_engine("postgresql+psycopg://", creator=lambda: connect(db_name), poolclass=NullPool)
                with engine.connect() as conn:
                    conn.exec_driver_sql("CREATE EXTENSION postgis")
                    conn.commit()
                    cfg = Config(str(ROOT / "backend/alembic.ini"))
                    cfg.attributes["connection"] = conn
                    command.upgrade(cfg, "head")
                engine.dispose()

                env = {
                    **os.environ,
                    "DB_NAME": db_name,
                    "DATA_DIR": str(data_dir),
                    "EARTH_SEARCH_STAC_URL": stac_url,
                    "PLANETARY_COMPUTER_STAC_URL": stac_url,
                    "ENMAP_STAC_URL": stac_url,
                    "OPEN_METEO_URL": meteo_url,
                    "OLLAMA_BASE_URL": "http://127.0.0.1:1",
                }
                with open(ROOT / "offline-demo.log", "w") as log:
                    processes.append(
                        subprocess.Popen(
                            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8001"],
                            cwd=ROOT / "backend",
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
                    with httpx.Client(timeout=3, trust_env=False) as probe:
                        for _ in range(90):
                            if any(p.poll() is not None for p in processes):
                                raise RuntimeError("Server exited during startup. Inspect offline-demo.log.")
                            try:
                                if probe.get("http://127.0.0.1:5174/api/health").status_code == 200:
                                    break
                            except httpx.HTTPError:
                                pass
                            time.sleep(0.5)
                        else:
                            raise RuntimeError("Offline demo servers did not start.")

                    seeded = seed_offline_demo("http://127.0.0.1:5174", fixture)
                    print(json.dumps({"offline_demo": "ready", **seeded}, indent=2))
                    if args.smoke_check:
                        return

                    print(
                        f"\nOffline demo ready at http://127.0.0.1:5174\n"
                        f"Sign in as username={fixture['account']['username']} password={fixture['account']['password']}\n"
                        f"Ctrl+C stops both servers and cleans up the disposable database.\n",
                        flush=True,
                    )
                    while True:
                        time.sleep(1)
            except KeyboardInterrupt:
                pass
            finally:
                for process in reversed(processes):
                    if process.poll() is None:
                        process.terminate()
                    process.wait(timeout=10)
                admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(db_name)))
    finally:
        mock_server.shutdown()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
