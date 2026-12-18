"""Phase 8 backend tests: persisted EN/MR/HI preferences, CSRF validation, and localized alerts/timeline."""
from __future__ import annotations

from datetime import datetime, timezone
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
from app.satellite import BandAsset, SceneCandidate

PASSWORD = "a memorable testing passphrase"
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}
FARM_PAYLOAD = {
    "name": "Phase 8 Cotton Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}


def _write_scene(folder: Path, *, scene_id: str, acquired_at: datetime, with_drop: bool = False) -> SceneCandidate:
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
        cloud_cover=3.0,
        assets={
            "blue": BandAsset("blue", str(folder / "B02.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "green": BandAsset("green", str(folder / "B03.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "red": BandAsset("red", str(folder / "B04.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "nir": BandAsset("nir", str(folder / "B08.tif"), 0.0001, -0.1, 0, 10.0, "EPSG:32643"),
            "scl": BandAsset("scl", str(folder / "SCL.tif"), 1.0, 0.0, 0, 20.0, "EPSG:32643"),
        },
    )


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p8_" + uuid4().hex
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


async def _register(client: httpx.AsyncClient, username: str) -> dict:
    r = await client.post("/api/auth/register", json={"username": username, "display_name": username, "password": PASSWORD})
    assert r.status_code == 201
    return r.json()


def test_preferences_persist_across_sessions(database):
    async def run():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app),
            base_url="http://127.0.0.1:8001",
            headers={"origin": "http://127.0.0.1:5174"},
        ) as client:
            user = await _register(client, "pref_farmer")
            assert user["preferred_language"] == "en"
            assert user["large_text"] is False
            assert user["read_aloud"] is True
            assert user["alerts_enabled"] is True

            # CSRF required for preference writes.
            bad_csrf = await client.patch("/api/auth/preferences", json={"preferred_language": "mr"})
            assert bad_csrf.status_code == 403

            headers = {"X-CSRF-Token": user["csrf_token"]}
            invalid_lang = await client.patch(
                "/api/auth/preferences", json={"preferred_language": "fr"}, headers=headers
            )
            assert invalid_lang.status_code == 422

            patched = await client.patch(
                "/api/auth/preferences",
                json={
                    "preferred_language": "mr",
                    "large_text": True,
                    "read_aloud": False,
                    "alerts_enabled": False,
                },
                headers=headers,
            )
            assert patched.status_code == 200
            p = patched.json()
            assert p["preferred_language"] == "mr"
            assert p["large_text"] is True
            assert p["read_aloud"] is False
            assert p["alerts_enabled"] is False

            # Preferences survive logout + fresh login.
            await client.post("/api/auth/logout", headers=headers)
            relogin = await client.post("/api/auth/login", json={"username": "pref_farmer", "password": PASSWORD})
            assert relogin.status_code == 200
            r_data = relogin.json()
            assert r_data["preferred_language"] == "mr"
            assert r_data["large_text"] is True
            assert r_data["read_aloud"] is False
            assert r_data["alerts_enabled"] is False

    import asyncio
    asyncio.run(run())


def test_multilingual_alerts_and_timeline_preserve_date_area_and_uncertainty(database, tmp_path, monkeypatch):
    nov_scene = _write_scene(
        tmp_path / "nov",
        scene_id="S2A_43QDB_20261120_0_L2A",
        acquired_at=datetime(2026, 11, 20, 5, 30, tzinfo=timezone.utc),
        with_drop=False,
    )
    dec_scene = _write_scene(
        tmp_path / "dec",
        scene_id="S2B_43QDB_20261214_0_L2A",
        acquired_at=datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc),
        with_drop=True,
    )

    class DualProvider:
        name = "earth-search"
        product = "sentinel-2-l2a"

        def search_scenes(self, *, geometry, start_date, end_date, **_kwargs):
            if start_date.month == 11:
                return [nov_scene]
            return [dec_scene]

    monkeypatch.setattr(
        "app.analyses.BackgroundTasks.add_task",
        lambda self, fn, *args, _p=DualProvider(), **kwargs: fn(*args, provider=_p, run_extra_sources=False, **kwargs),
    )

    async def run():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app),
            base_url="http://127.0.0.1:8001",
            headers={"origin": "http://127.0.0.1:5174"},
        ) as client:
            u1 = await _register(client, "lang_owner")
            h1 = {"X-CSRF-Token": u1["csrf_token"]}
            farm_res = await client.post("/api/farms", json=FARM_PAYLOAD, headers=h1)
            assert farm_res.status_code == 201
            farm_id = farm_res.json()["id"]
            season_id = farm_res.json()["seasons"][0]["id"]

            r_nov = await client.post(
                f"/api/farms/{farm_id}/analyses",
                json={"season_id": season_id, "start_date": "2026-11-15", "end_date": "2026-11-25"},
                headers=h1,
            )
            assert r_nov.status_code == 202

            r_dec = await client.post(
                f"/api/farms/{farm_id}/analyses",
                json={"season_id": season_id, "start_date": "2026-12-10", "end_date": "2026-12-18"},
                headers=h1,
            )
            assert r_dec.status_code == 202

            # Log visit + recovery status to check separation across languages.
            v_res = await client.post(
                f"/api/farms/{farm_id}/inspections",
                json={
                    "analysis_id": r_dec.json()["id"],
                    "patch_label": "Check first #1",
                    "findings": "Leaves wilting",
                    "condition_tag": "water_stress",
                },
                headers=h1,
            )
            assert v_res.status_code == 201
            await client.patch(
                f"/api/inspections/{v_res.json()['id']}",
                json={"recovery_status": "improving"},
                headers=h1,
            )

            # Check EN, MR and HI timelines all preserve dates, acres, uncertainty & next action.
            t_en = (await client.get(f"/api/farms/{farm_id}/timeline?lang=en")).json()
            t_mr = (await client.get(f"/api/farms/{farm_id}/timeline?lang=mr")).json()
            t_hi = (await client.get(f"/api/farms/{farm_id}/timeline?lang=hi")).json()

            assert len(t_en["alerts"]) == len(t_mr["alerts"]) == len(t_hi["alerts"]) == 1
            a_en, a_mr, a_hi = t_en["alerts"][0], t_mr["alerts"][0], t_hi["alerts"][0]
            assert "2026-12-14" in a_en["message"]
            assert "2026-12-14" in a_mr["message"] and "एकर" in a_mr["message"] and "खात्री" in a_mr["message"] and "तपासा" in a_mr["message"]
            assert "2026-12-14" in a_hi["message"] and "एकड़" in a_hi["message"] and "पुष्टि" in a_hi["message"] and "जांच" in a_hi["message"]

            # All three timelines retain separate alert, visit, recovery and measurement event kinds.
            for t in (t_en, t_mr, t_hi):
                kinds = {ev["kind"] for ev in t["events"]}
                assert {"alert", "visit", "recovery", "measurement"}.issubset(kinds)

            # Marathi & Hindi measurements do not force NDVI jargon on farmers.
            mr_obs = [ev for ev in t_mr["events"] if ev["kind"] == "measurement"]
            hi_obs = [ev for ev in t_hi["events"] if ev["kind"] == "measurement"]
            assert all("NDVI" not in ev["detail"] for ev in mr_obs)
            assert all("NDVI" not in ev["detail"] for ev in hi_obs)

            bad_lang = await client.get(f"/api/farms/{farm_id}/timeline?lang=fr")
            assert bad_lang.status_code == 422

            # Cross-account isolation.
            u2 = await _register(client, "lang_intruder")
            assert (await client.get(f"/api/farms/{farm_id}/timeline?lang=mr")).status_code == 404

    import asyncio
    asyncio.run(run())
