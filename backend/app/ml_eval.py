"""Phase 6 ML comparison (M01: K-Means & Isolation Forest vs rules) and XGBoost gate (M03)."""
from __future__ import annotations

import time
import tracemalloc
from typing import Any
from uuid import UUID

import numpy as np
from psycopg.types.json import Jsonb

from app.geospatial import STATUS_VALID
from app.zones import _align_grid, _load_grid_arrays

MIN_SUPERVISED_FARMS = 5
MIN_SUPERVISED_INSPECTIONS = 25
MIN_SUPERVISED_SEASONS = 2


def standardize_features(x: np.ndarray) -> np.ndarray:
    """Zero-mean unit-variance scaling with safe constant-column handling."""
    mean = np.mean(x, axis=0)
    std = np.std(x, axis=0)
    std[std < 1e-8] = 1.0
    return (x - mean) / std


def run_kmeans_zones(
    features: np.ndarray,
    *,
    k: int = 4,
    seed: int = 42,
    max_iter: int = 30,
) -> tuple[np.ndarray, np.ndarray]:
    """Deterministic k-means++ clustering returning (labels, centroids) in feature space."""
    n = features.shape[0]
    k_eff = max(1, min(k, n))
    rng = np.random.default_rng(seed)
    x = standardize_features(features)

    # k-means++ seeding
    centroids = np.empty((k_eff, x.shape[1]), dtype=np.float64)
    centroids[0] = x[int(rng.integers(0, n))]
    for c_idx in range(1, k_eff):
        dists = np.min(np.sum((x[:, None, :] - centroids[None, :c_idx, :]) ** 2, axis=2), axis=1)
        total = float(np.sum(dists))
        probs = dists / total if total > 0 else np.full(n, 1.0 / n)
        centroids[c_idx] = x[int(rng.choice(n, p=probs))]

    labels = np.zeros(n, dtype=np.int32)
    for _ in range(max_iter):
        dists = np.sum((x[:, None, :] - centroids[None, :, :]) ** 2, axis=2)
        new_labels = np.argmin(dists, axis=1).astype(np.int32)
        if np.array_equal(new_labels, labels):
            break
        labels = new_labels
        for c_idx in range(k_eff):
            members = x[labels == c_idx]
            if members.size > 0:
                centroids[c_idx] = np.mean(members, axis=0)

    raw_centroids = np.array([np.mean(features[labels == c_idx], axis=0) if np.any(labels == c_idx) else np.zeros(features.shape[1]) for c_idx in range(k_eff)])
    return labels, raw_centroids


def _avg_path_length_factor(n: int) -> float:
    if n <= 1:
        return 0.0
    if n == 2:
        return 1.0
    return 2.0 * (np.log(n - 1.0) + 0.5772156649) - (2.0 * (n - 1.0) / n)


def run_isolation_forest(
    features: np.ndarray,
    *,
    n_trees: int = 64,
    max_samples: int = 256,
    contamination: float = 0.10,
    seed: int = 42,
) -> tuple[np.ndarray, np.ndarray]:
    """Pure-NumPy Isolation Forest returning (is_anomaly_bool, anomaly_scores in [0, 1])."""
    n, d = features.shape
    x = standardize_features(features)
    rng = np.random.default_rng(seed)
    sample_size = min(max_samples, n)
    height_limit = int(np.ceil(np.log2(max(sample_size, 2))))
    c_norm = max(_avg_path_length_factor(sample_size), 1e-6)

    def build_and_score(idx_sub: np.ndarray) -> np.ndarray:
        def path_lengths(node_indices: np.ndarray, sub: np.ndarray, depth: int) -> np.ndarray:
            if depth >= height_limit or sub.shape[0] <= 1:
                return np.full(node_indices.shape[0], float(depth) + _avg_path_length_factor(sub.shape[0]), dtype=np.float64)
            col = int(rng.integers(0, d))
            col_vals = sub[:, col]
            lo, hi = float(np.min(col_vals)), float(np.max(col_vals))
            if hi - lo <= 1e-12:
                return np.full(node_indices.shape[0], float(depth) + _avg_path_length_factor(sub.shape[0]), dtype=np.float64)
            split = float(rng.uniform(lo, hi))
            left_sub = sub[sub[:, col] < split]
            right_sub = sub[sub[:, col] >= split]
            go_left = x[node_indices, col] < split

            out = np.empty(node_indices.shape[0], dtype=np.float64)
            if np.any(go_left):
                out[go_left] = path_lengths(node_indices[go_left], left_sub, depth + 1)
            if np.any(~go_left):
                out[~go_left] = path_lengths(node_indices[~go_left], right_sub, depth + 1)
            return out

        return path_lengths(np.arange(n), x[idx_sub], 0)

    total_depths = np.zeros(n, dtype=np.float64)
    for _ in range(n_trees):
        sub_idx = rng.choice(n, size=sample_size, replace=False) if n > sample_size else np.arange(n)
        total_depths += build_and_score(sub_idx)

    avg_depths = total_depths / float(n_trees)
    scores = np.power(2.0, -avg_depths / c_norm)
    threshold = float(np.quantile(scores, 1.0 - np.clip(contamination, 0.01, 0.45)))
    anomalies = scores >= threshold
    return anomalies, scores


def _benchmark(fn) -> tuple[Any, float, float]:
    tracemalloc.start()
    t0 = time.perf_counter()
    try:
        result = fn()
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        _, peak_bytes = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    return result, round(elapsed_ms, 2), round(peak_bytes / 1024.0, 2)


def _confusion_metrics(predicted: np.ndarray, rule_flagged: np.ndarray) -> dict[str, Any]:
    pred = predicted.astype(bool)
    truth = rule_flagged.astype(bool)
    tp = int(np.sum(pred & truth))
    fp = int(np.sum(pred & ~truth))
    fn = int(np.sum(~pred & truth))
    tn = int(np.sum(~pred & ~truth))
    n = pred.size
    return {
        "flagged_pixels": int(np.sum(pred)),
        "true_positives_vs_rules": tp,
        "false_alarms_vs_rules": fp,
        "misses_vs_rules": fn,
        "agreement_rate": round((tp + tn) / n, 4) if n else 0.0,
        "precision_vs_rules": round(tp / (tp + fp), 4) if (tp + fp) else None,
        "recall_vs_rules": round(tp / (tp + fn), 4) if (tp + fn) else None,
    }


def evaluate_xgboost_readiness(conn) -> dict[str, Any]:
    """Check whether enough independent field-labeled observations across held-out farms exist (M03)."""
    stats = conn.execute(
        """
        SELECT count(*) AS total_visits,
               count(*) FILTER (WHERE i.condition_tag <> 'unknown' AND i.analysis_id IS NOT NULL) AS labeled_visits,
               count(DISTINCT i.farm_id) FILTER (WHERE i.condition_tag <> 'unknown' AND i.analysis_id IS NOT NULL) AS labeled_farms,
               count(DISTINCT a.season_id) FILTER (WHERE i.condition_tag <> 'unknown' AND a.season_id IS NOT NULL) AS labeled_seasons
        FROM inspections i
        LEFT JOIN analyses a ON a.id = i.analysis_id
        """
    ).fetchone()

    labeled_visits = int(stats["labeled_visits"] or 0)
    labeled_farms = int(stats["labeled_farms"] or 0)
    labeled_seasons = int(stats["labeled_seasons"] or 0)

    missing: list[str] = []
    if labeled_farms < MIN_SUPERVISED_FARMS:
        missing.append(f"Need {MIN_SUPERVISED_FARMS} independent labeled farms for held-out splits (have {labeled_farms}).")
    if labeled_visits < MIN_SUPERVISED_INSPECTIONS:
        missing.append(f"Need {MIN_SUPERVISED_INSPECTIONS} ground-verified field visits linked to analyses (have {labeled_visits}).")
    if labeled_seasons < MIN_SUPERVISED_SEASONS:
        missing.append(f"Need {MIN_SUPERVISED_SEASONS} distinct seasons to test cross-season generalization (have {labeled_seasons}).")

    ready = len(missing) == 0
    return {
        "model": "xgboost",
        "decision": "ready_for_experiment" if ready else "deferred",
        "ready": ready,
        "counts": {
            "total_visits": int(stats["total_visits"] or 0),
            "labeled_visits": labeled_visits,
            "labeled_farms": labeled_farms,
            "labeled_seasons": labeled_seasons,
        },
        "thresholds": {
            "min_farms": MIN_SUPERVISED_FARMS,
            "min_visits": MIN_SUPERVISED_INSPECTIONS,
            "min_seasons": MIN_SUPERVISED_SEASONS,
        },
        "missing_evidence": missing,
        "reason": (
            "Supervised dataset meets minimum held-out farm and season thresholds."
            if ready
            else "Training deferred: insufficient independent ground-truth labels across held-out farms and seasons."
        ),
    }


def evaluate_ml_against_rules(conn, analysis_id: UUID) -> dict[str, Any]:
    """Benchmark K-Means and Isolation Forest against the Phase 5 rule baseline (M01 + M03)."""
    latest = conn.execute(
        "SELECT id, farm_id, baseline_analysis_id, inspection_data_path, comparison_summary FROM analyses WHERE id = %s",
        (analysis_id,),
    ).fetchone()
    if not latest:
        raise ValueError("Analysis not found.")

    latest_loaded = _load_grid_arrays(latest.get("inspection_data_path"))
    if latest_loaded is None:
        raise ValueError("Analysis raster grid is not available yet.")
    latest_meta, ndvi_latest, status_latest = latest_loaded
    h, w = ndvi_latest.shape
    bounds = latest_meta["bounds_wgs84"]

    valid_mask = (status_latest == STATUS_VALID) & np.isfinite(ndvi_latest)
    feature_cols = [ndvi_latest]
    feature_names = ["ndvi_latest"]

    delta_ndvi: np.ndarray | None = None
    if latest.get("baseline_analysis_id"):
        base_row = conn.execute(
            "SELECT inspection_data_path FROM analyses WHERE id = %s",
            (latest["baseline_analysis_id"],),
        ).fetchone()
        base_loaded = _load_grid_arrays(base_row.get("inspection_data_path")) if base_row else None
        if base_loaded is not None:
            b_meta, ndvi_b_raw, status_b_raw = base_loaded
            ndvi_base, status_base = _align_grid(ndvi_b_raw, status_b_raw, b_meta["bounds_wgs84"], w, h, bounds)
            valid_mask = valid_mask & (status_base == STATUS_VALID) & np.isfinite(ndvi_base)
            delta_ndvi = ndvi_latest - ndvi_base
            feature_cols.append(delta_ndvi)
            feature_names.append("delta_ndvi")

    # Rule-flagged reference pixels (same decline rule as Phase 5 Z01/Z02).
    if delta_ndvi is not None:
        rule_flagged = (delta_ndvi[valid_mask] <= -0.10)
    else:
        rule_flagged = (ndvi_latest[valid_mask] < 0.25)

    valid_count = int(np.sum(valid_mask))
    xgboost_gate = evaluate_xgboost_readiness(conn)

    if valid_count < 16:
        report = {
            "status": "insufficient_pixels",
            "valid_pixels": valid_count,
            "feature_names": feature_names,
            "rule_baseline": {"decision": "adopted", "flagged_pixels": int(np.sum(rule_flagged))},
            "candidates": [],
            "xgboost_gate": xgboost_gate,
            "summary": "Fewer than 16 valid pixels; unsupervised clustering skipped and Phase 5 rules retained.",
        }
    else:
        features = np.column_stack([col[valid_mask] for col in feature_cols]).astype(np.float64)

        (km_labels, km_centroids), km_ms, km_kb = _benchmark(lambda: run_kmeans_zones(features, k=4))
        # Identify the cluster with lowest delta_ndvi (or lowest ndvi if single date).
        sort_col = 1 if delta_ndvi is not None else 0
        flagged_cluster = int(np.argmin(km_centroids[:, sort_col]))
        km_pred = km_labels == flagged_cluster
        km_metrics = _confusion_metrics(km_pred, rule_flagged)

        (iso_pred, iso_scores), iso_ms, iso_kb = _benchmark(lambda: run_isolation_forest(features, contamination=0.10))
        iso_metrics = _confusion_metrics(iso_pred, rule_flagged)

        # Conservative adoption policy: retain Phase 5 rules when unsupervised methods produce excess false alarms.
        km_decision = "deferred" if (km_metrics["false_alarms_vs_rules"] > km_metrics["true_positives_vs_rules"]) else "exploratory_only"
        iso_decision = "deferred" if (iso_metrics["false_alarms_vs_rules"] > iso_metrics["true_positives_vs_rules"]) else "exploratory_only"

        report = {
            "status": "evaluated",
            "valid_pixels": valid_count,
            "feature_names": feature_names,
            "rule_baseline": {
                "name": "Phase 5 transparent rules",
                "decision": "adopted",
                "flagged_pixels": int(np.sum(rule_flagged)),
                "reason": "Deterministic, threshold-grounded and preserves non-overlapping clipped field totals without false-alarm inflation on uniform plots.",
            },
            "candidates": [
                {
                    "name": "K-Means (k=4)",
                    "decision": km_decision,
                    "runtime_ms": km_ms,
                    "peak_memory_kb": km_kb,
                    **km_metrics,
                    "reason": (
                        "Partitions even uniform healthy fields into 4 clusters, causing false alarms when no real decline exists."
                        if km_decision == "deferred"
                        else "Tracks relative spatial groupings for exploration; rules remain authoritative."
                    ),
                },
                {
                    "name": "Isolation Forest (64 trees, 10% contamination)",
                    "decision": iso_decision,
                    "runtime_ms": iso_ms,
                    "peak_memory_kb": iso_kb,
                    "mean_anomaly_score": round(float(np.mean(iso_scores)), 4),
                    **iso_metrics,
                    "reason": (
                        "Fixed contamination forces ~10% anomalies regardless of actual crop decline; deferred in favour of rules."
                        if iso_decision == "deferred"
                        else "Useful for spotting unusual spectral outliers; requires rule verification before alerting."
                    ),
                },
            ],
            "xgboost_gate": xgboost_gate,
            "summary": (
                f"Evaluated on {valid_count} pixels ({int(np.sum(rule_flagged))} rule-flagged). "
                "Phase 5 rules retained; unsupervised models remain exploratory/deferred and XGBoost is deferred until field labels accumulate."
            ),
        }

    conn.execute(
        "INSERT INTO ai_evaluations (analysis_id, kind, results) VALUES (%s, 'ml_comparison', %s)",
        (analysis_id, Jsonb(report)),
    )
    return report
