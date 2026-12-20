"""Phase 9 V01-V02 tests: consent enforcement, split isolation, confusion metrics excluding unknown, access control, outages, and laptop resources."""
from __future__ import annotations

import asyncio
import os
import time
import tracemalloc
from uuid import uuid4

from alembic import command
from alembic.config import Config
import httpx
import numpy as np
from psycopg import sql
import pytest
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app import accounts, main
from app.database import ROOT, connect
from app.ml_eval import run_kmeans_zones
from app.validation import measure_laptop_resources

PASSWORD = "a memorable testing passphrase"
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p9_" + uuid4().hex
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
            monkeypatch.setenv("DB_NAME", name)
            monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
            accounts.attempts.clear()
            yield name
            engine.dispose()
        finally:
            admin.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))


async def _register(client: httpx.AsyncClient, username: str) -> dict:
    r = await client.post("/api/auth/register", json={"username": username, "display_name": username, "password": PASSWORD})
    assert r.status_code == 201, r.text
    return r.json()


def test_validation_consent_splits_and_metrics(database):
    async def run():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app),
            base_url="http://127.0.0.1:8001",
            headers={"origin": "http://127.0.0.1:5174"},
        ) as client:
            owner = await _register(client, "v01_owner")
            h1 = {"X-CSRF-Token": owner["csrf_token"]}

            eval_farm = (await client.post(
                "/api/farms",
                json={"name": "Held-out Cotton Plot", "crop": "Cotton", "sowing_date": "2026-06-15", "boundary": SHAPE},
                headers=h1,
            )).json()
            train_farm = (await client.post(
                "/api/farms",
                json={"name": "Training Cotton Plot", "crop": "Cotton", "sowing_date": "2026-06-16", "boundary": SHAPE},
                headers=h1,
            )).json()

            assert eval_farm["split_role"] == "evaluation"
            assert eval_farm["consent_recorded"] is False
            season_eval = eval_farm["seasons"][0]["id"]
            season_train = train_farm["seasons"][0]["id"]

            # 1) Unconsented sample must be rejected.
            unconsented = await client.post(
                f"/api/farms/{eval_farm['id']}/validation-samples",
                json={
                    "consent_granted": True,
                    "sample_group": "flagged_patch",
                    "predicted_flagged": True,
                    "scene_date": "2026-12-14",
                    "visit_date": "2026-12-15",
                    "ground_outcome": "confirmed_issue",
                },
                headers=h1,
            )
            assert unconsented.status_code == 422

            # 2) Grant consent cleanly and designate training vs evaluation farms.
            s1 = await client.patch(
                f"/api/farms/{eval_farm['id']}/validation-settings",
                json={"consent_recorded": True, "consent_note": "Signed field trial consent", "split_role": "evaluation"},
                headers=h1,
            )
            assert s1.status_code == 200 and s1.json()["consent_recorded"] is True
            s2 = await client.patch(
                f"/api/farms/{train_farm['id']}/validation-settings",
                json={"consent_recorded": True, "consent_note": "Training consent", "split_role": "training"},
                headers=h1,
            )
            assert s2.status_code == 200 and s2.json()["split_role"] == "training"

            # 3) Split leakage check: saving 'training' sample on an evaluation farm must fail (422).
            leak = await client.post(
                f"/api/farms/{eval_farm['id']}/validation-samples",
                json={
                    "consent_granted": True,
                    "dataset_split": "training",
                    "sample_group": "flagged_patch",
                    "predicted_flagged": True,
                    "visit_date": "2026-12-15",
                    "ground_outcome": "confirmed_issue",
                },
                headers=h1,
            )
            assert leak.status_code == 422

            # Visit before scene date must be rejected (422).
            bad_date = await client.post(
                f"/api/farms/{eval_farm['id']}/validation-samples",
                json={
                    "consent_granted": True,
                    "sample_group": "flagged_patch",
                    "predicted_flagged": True,
                    "scene_date": "2026-12-14",
                    "visit_date": "2026-12-12",
                    "ground_outcome": "confirmed_issue",
                },
                headers=h1,
            )
            assert bad_date.status_code == 422

            # 4) Save TP, FP, FN, TN + unknown on held-out eval farm.
            eval_cases = [
                ("flagged_patch", True, "confirmed_issue"),
                ("flagged_patch", True, "no_issue_normal"),
                ("typical_patch", False, "confirmed_issue"),
                ("typical_patch", False, "no_issue_normal"),
                ("flagged_patch", True, "unknown"),
            ]
            for grp, pred, out in eval_cases:
                res = await client.post(
                    f"/api/farms/{eval_farm['id']}/validation-samples",
                    json={
                        "season_id": season_eval,
                        "consent_granted": True,
                        "sample_group": grp,
                        "predicted_flagged": pred,
                        "scene_date": "2026-12-14",
                        "visit_date": "2026-12-16",
                        "crop_stage": "boll_formation",
                        "ground_outcome": out,
                    },
                    headers=h1,
                )
                assert res.status_code == 201, res.text

            # 5) Save training samples on training farm -> must NOT mix into eval metrics.
            for _ in range(3):
                tr = await client.post(
                    f"/api/farms/{train_farm['id']}/validation-samples",
                    json={
                        "season_id": season_train,
                        "consent_granted": True,
                        "sample_group": "flagged_patch",
                        "predicted_flagged": True,
                        "visit_date": "2026-12-16",
                        "ground_outcome": "confirmed_issue",
                    },
                    headers=h1,
                )
                assert tr.status_code == 201

            rep = await client.get("/api/validation/report")
            assert rep.status_code == 200
            data = rep.json()
            assert data["release_classification"] == "research_prototype"
            assert data["effectiveness_claims_open"] is True
            assert data["confusion_matrix"] == {
                "true_positives": 1,
                "false_alarms": 1,
                "missed_cases": 1,
                "verified_stable": 1,
                "unknown_excluded": 1,
            }
            assert data["sample_sizes"]["evaluation_labeled_samples"] == 4
            assert data["sample_sizes"]["evaluation_unknown_excluded"] == 1
            assert data["sample_sizes"]["training_samples_isolated"] == 3
            assert data["rates"]["false_discovery_rate"] == pytest.approx(0.5)
            assert data["rates"]["missed_case_rate"] == pytest.approx(0.5)
            assert data["laptop_resources"]["gpu_required"] is False
            assert len(data["untested_claims"]) >= 3

            # 6) Cross-owner isolation.
            await _register(client, "v01_other")
            assert (await client.get(f"/api/farms/{eval_farm['id']}/validation-samples")).status_code == 404
            assert (await client.patch(
                f"/api/farms/{eval_farm['id']}/validation-settings",
                json={"consent_recorded": False},
                headers={"X-CSRF-Token": (await client.get("/api/auth/me")).json()["csrf_token"]},
            )).status_code == 404

    asyncio.run(run())


def test_v02_laptop_resources_and_workload_budget(database):
    tracemalloc.start()
    try:
        t0 = time.perf_counter()
        rng = np.random.default_rng(9)
        feats = rng.normal(0.5, 0.1, size=(1200, 2))
        labels, _ = run_kmeans_zones(feats, k=4, seed=9)
        assert labels.shape == (1200,)
        kmeans_ms = (time.perf_counter() - t0) * 1000.0

        with connect() as conn:
            res = measure_laptop_resources(conn)

        assert res["cpu_cores"] >= 1
        assert res["db_ping_ms"] >= 0.0
        assert res["postgis_query_ms"] >= 0.0
        assert res["traced_peak_kb"] is not None and res["traced_peak_kb"] > 0
        if os.name == "nt":
            assert res["process_rss_mb"] is not None and res["process_rss_mb"] > 0
        if res["process_rss_mb"] is not None:
            # Stay cleanly within a conservative local worker footprint (<< 24 GB laptop RAM).
            assert res["process_rss_mb"] < 1500.0
        assert kmeans_ms < 5000.0
    finally:
        tracemalloc.stop()
