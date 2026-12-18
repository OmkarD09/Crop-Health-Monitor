"""Phase 10 H01 tests: clean-install config safety, redacted demo fixture, fresh schema upgrade & offline flow."""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path
import re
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

from app import accounts, farms, main
from app.database import ROOT, connect
from app.satellite import BandAsset, SceneCandidate

FIXTURE_PATH = ROOT / "samples/redacted_demo.json"


def test_env_example_and_redacted_fixture_safety():
    env_text = (ROOT / ".env.example").read_text(encoding="utf-8")
    for expected in (
        "POSTGRES_PASSWORD=",
        "DB_PORT=55432",
        "MONITOR_INTERVAL_SECONDS=",
        "OPEN_METEO_URL=",
        "OLLAMA_BASE_URL=",
        "BHOONIDHI_USER_ID=",
        "DLR_EOC_USERNAME=",
    ):
        assert expected in env_text
    # Ensure no non-empty password was accidentally left in .env.example.
    assert re.search(r"(?m)^POSTGRES_PASSWORD=\S+", env_text) is None

    raw_text = FIXTURE_PATH.read_text(encoding="utf-8")
    assert "@" not in raw_text, "Redacted sample dataset must not contain private emails."
    data = json.loads(raw_text)
    assert data["synthetic_redacted"] is True
    assert "provenance" in data and "Synthetic" in data["provenance"]

    # Validate farm geometry through actual GeoJSON Boundary Pydantic model.
    parsed = farms.FarmCreate(
        name=data["farm"]["name"],
        crop=data["farm"]["crop"],
        sowing_date=data["farm"]["sowing_date"],
        boundary=data["farm"]["boundary"],
    )
    coords = parsed.boundary.coordinates[0]
    assert len(coords) == 5 and coords[0] == coords[-1]


def _write_scene(folder: Path, *, scene_id: str, acquired_at: datetime, with_drop: bool) -> SceneCandidate:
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
        red[8:13, 8:13] = 4500
        nir[8:13, 8:13] = 4500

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
        cloud_cover=2.5,
        assets={
            "blue": BandAsset("blue", str(folder / "B02.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "green": BandAsset("green", str(folder / "B03.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "red": BandAsset("red", str(folder / "B04.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "nir": BandAsset("nir", str(folder / "B08.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "scl": BandAsset("scl", str(folder / "SCL.tif"), 1.0, 0.0, 0, 20.0, "EPSG:32643"),
        },
    )


def test_clean_install_base_to_head_and_offline_redacted_pipeline(tmp_path, monkeypatch):
    name = "monitor_p10_" + uuid4().hex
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
                tables = {
                    r[0]
                    for r in conn.exec_driver_sql(
                        "SELECT tablename FROM pg_tables WHERE schemaname='public'"
                    ).all()
                }
                assert {
                    "farmers", "farms", "boundaries", "seasons", "observations",
                    "analyses", "zones", "inspections", "ai_evaluations",
                    "weather_snapshots", "alerts", "monitoring_checks", "validation_samples",
                }.issubset(tables)
            engine.dispose()

            monkeypatch.setenv("DB_NAME", name)
            monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
            monkeypatch.setenv("OPEN_METEO_URL", "http://127.0.0.1:1/offline")
            monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:1")
            accounts.attempts.clear()

            fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
            base_scene = _write_scene(
                tmp_path / "base",
                scene_id=fixture["scenes"]["baseline"]["scene_id"],
                acquired_at=datetime.fromisoformat(fixture["scenes"]["baseline"]["acquired_at"]),
                with_drop=False,
            )
            latest_scene = _write_scene(
                tmp_path / "latest",
                scene_id=fixture["scenes"]["latest"]["scene_id"],
                acquired_at=datetime.fromisoformat(fixture["scenes"]["latest"]["acquired_at"]),
                with_drop=True,
            )

            class OfflineProvider:
                name = "earth-search"
                product = "sentinel-2-l2a"

                def search_scenes(self, *, geometry, start_date, end_date, **_kwargs):
                    return [base_scene] if start_date.month == 11 else [latest_scene]

            monkeypatch.setattr(
                "app.analyses.BackgroundTasks.add_task",
                lambda self, fn, *args, _p=OfflineProvider(), **kwargs: fn(
                    *args, provider=_p, run_extra_sources=False, **kwargs
                ),
            )

            async def run():
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=main.app),
                    base_url="http://127.0.0.1:8001",
                    headers={"origin": "http://127.0.0.1:5174"},
                ) as client:
                    acct = fixture["account"]
                    reg = await client.post(
                        "/api/auth/register",
                        json={"username": acct["username"], "display_name": acct["display_name"], "password": acct["password"]},
                    )
                    assert reg.status_code == 201
                    h = {"X-CSRF-Token": reg.json()["csrf_token"]}

                    f_in = fixture["farm"]
                    farm = (await client.post(
                        "/api/farms",
                        json={
                            "name": f_in["name"],
                            "crop": f_in["crop"],
                            "sowing_date": f_in["sowing_date"],
                            "boundary": f_in["boundary"],
                        },
                        headers=h,
                    )).json()
                    fid = farm["id"]
                    sid = farm["seasons"][0]["id"]

                    for k in ("baseline", "latest"):
                        sc = fixture["scenes"][k]
                        res = await client.post(
                            f"/api/farms/{fid}/analyses",
                            json={"season_id": sid, "start_date": sc["start_date"], "end_date": sc["end_date"]},
                            headers=h,
                        )
                        assert res.status_code == 202
                        aid = res.json()["id"]

                    # Verify offline weather fallback doesn't break timeline or zones.
                    weather = await client.get(f"/api/farms/{fid}/weather")
                    assert weather.status_code == 200
                    assert weather.json()["status"] == "unavailable"

                    tl = await client.get(f"/api/farms/{fid}/timeline?lang=mr")
                    assert tl.status_code == 200
                    assert len(tl.json()["alerts"]) == 1

                    ask = await client.post(
                        f"/api/analyses/{aid}/ask",
                        json={"language": "mr", "question": "Where should I walk first?", "compare_candidates": False},
                        headers=h,
                    )
                    assert ask.status_code == 200
                    assert ask.json()["source_used"] == "template_fallback"

                    rep = await client.get("/api/validation/report")
                    assert rep.status_code == 200
                    assert rep.json()["release_classification"] == "research_prototype"

            asyncio.run(run())
        finally:
            admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))
