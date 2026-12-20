"""Run Phase 9 V02 laptop CPU, memory and pipeline runtime benchmark on disposable DB."""
from __future__ import annotations

import json
import sys
import time
import tracemalloc
from pathlib import Path
from uuid import uuid4

import numpy as np
from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))

from app.database import connect  # noqa: E402
from app.geospatial import compute_evi, compute_ndvi, compute_ndwi, compute_savi  # noqa: E402
from app.ml_eval import run_isolation_forest, run_kmeans_zones  # noqa: E402
from app.validation import measure_laptop_resources  # noqa: E402


def main():
    tracemalloc.start()
    name = "monitor_bench_" + uuid4().hex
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

            # Measure optical computation on 64x64 10m synthetic tile (~41 ha field window).
            t_opt = time.perf_counter()
            blue = np.full((64, 64), 0.18, dtype=np.float32)
            green = np.full((64, 64), 0.22, dtype=np.float32)
            red = np.full((64, 64), 0.20, dtype=np.float32)
            nir = np.full((64, 64), 0.65, dtype=np.float32)
            ndvi = compute_ndvi(nir=nir, red=red)
            _ = compute_ndwi(green=green, nir=nir)
            _ = compute_evi(nir=nir, red=red, blue=blue)
            _ = compute_savi(nir=nir, red=red)
            opt_ms = round((time.perf_counter() - t_opt) * 1000.0, 2)
            assert ndvi.shape == (64, 64)

            # Measure ML M01 comparison overhead on 1,600 valid pixels.
            rng = np.random.default_rng(1)
            feats = rng.normal(0.5, 0.12, size=(1600, 2))
            t_km = time.perf_counter()
            run_kmeans_zones(feats, k=4, seed=42)
            km_ms = round((time.perf_counter() - t_km) * 1000.0, 2)

            t_if = time.perf_counter()
            run_isolation_forest(feats, n_trees=64, seed=42)
            if_ms = round((time.perf_counter() - t_if) * 1000.0, 2)

            with connect(name) as conn:
                res = measure_laptop_resources(conn)

            report = {
                "laptop_resources": res,
                "benchmarks_ms": {
                    "optical_64x64_ndvi_evi_savi_ndwi_ms": opt_ms,
                    "kmeans_1600px_ms": km_ms,
                    "isolation_forest_1600px_ms": if_ms,
                },
            }
            print(json.dumps(report, indent=2))
        finally:
            admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))
            tracemalloc.stop()


if __name__ == "__main__":
    main()
