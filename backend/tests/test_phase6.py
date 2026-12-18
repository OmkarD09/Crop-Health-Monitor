"""Phase 6 tests: K-Means & Isolation Forest benchmarks (M01), EN/MR/HI grounded assistant (M02), and XGBoost gate (M03)."""
from __future__ import annotations

import asyncio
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
from app.assistant import (
    compare_assistant_candidates,
    render_template_explanation,
    verify_grounded_response,
)
from app.database import ROOT, connect
from app.ml_eval import run_isolation_forest, run_kmeans_zones
from app.satellite import BandAsset, SceneCandidate

PASSWORD = "a memorable testing passphrase"
SHAPE = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002]]],
}
FARM_PAYLOAD = {
    "name": "Phase 6 AI Field",
    "crop": "Cotton",
    "sowing_date": "2026-06-15",
    "boundary": SHAPE,
}


def _write_scene(folder: Path, *, scene_id: str, acquired_at: datetime, with_drop: bool = False) -> SceneCandidate:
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
        red[8:12, 8:12] = 4500
        nir[8:12, 8:12] = 4500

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


def test_m01_kmeans_and_isolation_forest_algorithms():
    rng = np.random.default_rng(7)
    healthy = rng.normal(loc=[0.65, 0.0], scale=[0.02, 0.01], size=(180, 2))
    stressed = rng.normal(loc=[0.25, -0.35], scale=[0.02, 0.02], size=(20, 2))
    features = np.vstack([healthy, stressed])

    labels, centroids = run_kmeans_zones(features, k=4, seed=42)
    assert labels.shape == (200,) and centroids.shape == (4, 2)
    lowest_cluster = int(np.argmin(centroids[:, 1]))
    assert np.mean(labels[180:] == lowest_cluster) > 0.85

    anomalies, scores = run_isolation_forest(features, n_trees=64, contamination=0.10, seed=42)
    assert anomalies.shape == (200,) and scores.shape == (200,)
    assert np.sum(anomalies[180:]) >= 10


def test_m02_grounding_verifier_multilingual_templates():
    facts = {
        "analysis_id": "sample",
        "farm_name": "Phase 6 AI Field",
        "crop": "Cotton",
        "boundary_version": 1,
        "state": "ready",
        "latest_date": "2026-12-14",
        "baseline_date": "2026-11-20",
        "coverage_pct": 100,
        "field_area_acres": 11.52,
        "ndvi_median": 0.62,
        "confidence": "moderate",
        "withheld_reasons": [],
        "top_patch": {
            "zone_class": "check_first",
            "patch_number": 1,
            "area_acres": 0.40,
            "delta_ndvi": -0.42,
            "reason": "NDVI dropped",
            "next_step": "Walk to this patch first.",
        },
    }

    for lang in ("en", "mr", "hi"):
        text = render_template_explanation(facts, lang=lang)
        check = verify_grounded_response(text, facts, lang=lang)
        assert check["grounded"] is True, (lang, check, text)

    # Hallucinated NDVI or disease claim must fail grounding verification.
    hallucinated = "Phase 6 AI Field on 2026-12-14 has confirmed disease with NDVI 0.99; check in person."
    bad_check = verify_grounded_response(hallucinated, facts, lang="en")
    assert bad_check["grounded"] is False
    assert bad_check["has_forbidden_claim"] is True
    assert "0.99" in bad_check["ungrounded_numbers"]


@pytest.fixture
def database(monkeypatch, tmp_path):
    name = "monitor_p6_" + uuid4().hex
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
            monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:1")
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


def test_phase6_ml_eval_assistant_fallback_and_xgboost_gate(database, tmp_path, monkeypatch):
    owner, other = Client(), Client()
    owner.register("p6_owner")
    other.register("p6_other")

    farm = owner.request("POST", "/farms", json=FARM_PAYLOAD).json()
    farm_id = farm["id"]
    season_id = farm["seasons"][0]["id"]

    base_dir = tmp_path / "base"
    latest_dir = tmp_path / "latest"
    base_dir.mkdir(); latest_dir.mkdir()
    s2_base = _write_scene(base_dir, scene_id="S2_P6_BASE", acquired_at=datetime(2026, 11, 20, 5, 30, tzinfo=timezone.utc), with_drop=False)
    s2_latest = _write_scene(latest_dir, scene_id="S2_P6_LATEST", acquired_at=datetime(2026, 12, 14, 5, 30, tzinfo=timezone.utc), with_drop=True)

    monkeypatch.setenv("ENMAP_STAC_URL", "http://127.0.0.1:1/unused")
    for scene, s_dt, e_dt in [
        (s2_base, "2026-11-15", "2026-11-25"),
        (s2_latest, "2026-12-10", "2026-12-18"),
    ]:
        class StubS2:
            name = "earth-search"; product = "sentinel-2-l2a"
            def search_scenes(self, _s=scene, **_kwargs): return [_s]
        monkeypatch.setattr(
            "app.analyses.BackgroundTasks.add_task",
            lambda self, fn, *args, _p=StubS2(), **kwargs: fn(*args, provider=_p, run_extra_sources=False, **kwargs),
        )
        r = owner.request("POST", f"/farms/{farm_id}/analyses", json={"season_id": season_id, "start_date": s_dt, "end_date": e_dt})
        assert r.status_code == 202
        latest_id = r.json()["id"]

    # 1) M01 & M03 via API
    ml_resp = owner.request("POST", f"/analyses/{latest_id}/ml-eval")
    assert ml_resp.status_code == 200, ml_resp.text
    ml_body = ml_resp.json()
    assert ml_body["status"] == "evaluated"
    assert ml_body["rule_baseline"]["decision"] == "adopted"
    assert len(ml_body["candidates"]) == 2
    assert all(c["runtime_ms"] >= 0 and c["peak_memory_kb"] >= 0 for c in ml_body["candidates"])
    assert ml_body["xgboost_gate"]["decision"] == "deferred"
    assert ml_body["xgboost_gate"]["ready"] is False

    assert owner.request("GET", f"/analyses/{latest_id}/ml-eval").json()["status"] == "evaluated"
    assert owner.request("GET", f"/farms/{farm_id}/ml-readiness").json()["decision"] == "deferred"

    # 2) M02 Ask AI across EN/MR/HI with Ollama unavailable -> template_fallback works without GPU
    for lang in ("en", "mr", "hi"):
        ask = owner.request("POST", f"/analyses/{latest_id}/ask", json={"language": lang, "question": "Where should I walk first?"})
        assert ask.status_code == 200, ask.text
        ask_body = ask.json()
        assert ask_body["source_used"] == "template_fallback"
        assert "2026-12-14" in ask_body["answer"]
        assert [c["candidate"] for c in ask_body["candidates"]] == ["template_fallback", "nemotron", "qwen"]
        assert ask_body["candidates"][1]["status"] == "unavailable"

    # Also test mocked Ollama candidate: 1 ungrounded rejected + 1 grounded accepted!
    def mock_ollama(req: httpx.Request):
        body = req.read().decode("utf-8")
        if "nemotron" in body:
            return httpx.Response(200, json={"response": "Phase 6 AI Field on 2026-12-14 has confirmed disease with NDVI 0.99."})
        return httpx.Response(200, json={"response": "Phase 6 AI Field on 2026-12-14 (100% clear): check priority patch in person; cannot confirm disease."})

    with connect() as conn:
        from psycopg.rows import dict_row
    with connect(row_factory=dict_row) as conn:
        cand_eval = compare_assistant_candidates(
            conn, latest_id, lang="en", ollama_client=httpx.Client(transport=httpx.MockTransport(mock_ollama))
        )
        by_name = {c["candidate"]: c for c in cand_eval["candidates"]}
        assert by_name["nemotron"]["status"] == "ungrounded_rejected"
        assert by_name["qwen"]["status"] == "passed"
        assert cand_eval["source_used"] == "qwen"

    # 3) Cross-account isolation
    assert other.request("POST", f"/analyses/{latest_id}/ml-eval").status_code == 404
    assert other.request("GET", f"/analyses/{latest_id}/ml-eval").status_code == 404
    assert other.request("POST", f"/analyses/{latest_id}/ask", json={"language": "en"}).status_code == 404
    assert other.request("GET", f"/farms/{farm_id}/ml-readiness").status_code == 404
