"""Phase 9 field validation metrics, consent enforcement, split separation & resource telemetry (V01-V02)."""
from __future__ import annotations

import ctypes
import ctypes.wintypes as w
import os
from pathlib import Path
import shutil
import time
import tracemalloc
from typing import Any
from uuid import UUID

from fastapi import HTTPException

from app.database import Settings

MIN_EVAL_FARMS = 5
MIN_EVAL_LABELED = 25
MIN_EVAL_SEASONS = 2


def get_process_memory_mb() -> dict[str, float | None]:
    """Read actual process RSS & peak memory via Win32 psapi or POSIX resource without paid tooling."""
    try:
        if os.name == "nt":
            class _PMC(ctypes.Structure):
                _fields_ = [
                    ("cb", w.DWORD),
                    ("PageFaultCount", w.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            pmc = _PMC()
            pmc.cb = ctypes.sizeof(pmc)
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            k32_mem = getattr(kernel32, "K32GetProcessMemoryInfo", None)
            if k32_mem is None:
                psapi = ctypes.WinDLL("psapi", use_last_error=True)
                k32_mem = psapi.GetProcessMemoryInfo
            k32_mem.argtypes = [w.HANDLE, ctypes.POINTER(_PMC), w.DWORD]
            k32_mem.restype = w.BOOL
            handle = kernel32.GetCurrentProcess()
            if k32_mem(handle, ctypes.byref(pmc), pmc.cb):
                return {
                    "rss_mb": round(pmc.WorkingSetSize / 1048576.0, 2),
                    "peak_rss_mb": round(pmc.PeakWorkingSetSize / 1048576.0, 2),
                }
        else:
            import resource  # type: ignore

            usage = resource.getrusage(resource.RUSAGE_SELF)
            # Linux ru_maxrss is KB; macOS is bytes.
            peak_mb = usage.ru_maxrss / (1048576.0 if os.uname().sysname == "Darwin" else 1024.0)
            return {"rss_mb": round(peak_mb, 2), "peak_rss_mb": round(peak_mb, 2)}
    except Exception:
        pass
    return {"rss_mb": None, "peak_rss_mb": None}


def measure_laptop_resources(conn, data_dir: Path | None = None) -> dict[str, Any]:
    """Measure live DB latency, process memory, traced heap, and raster storage footprint."""
    t0 = time.perf_counter()
    conn.execute("SELECT 1").fetchone()
    db_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    t1 = time.perf_counter()
    pgis_row = conn.execute("SELECT postgis_lib_version()").fetchone()
    postgis_ms = round((time.perf_counter() - t1) * 1000.0, 2)
    if isinstance(pgis_row, dict):
        postgis_ver = next(iter(pgis_row.values()), "unknown")
    else:
        postgis_ver = pgis_row[0] if pgis_row else "unknown"

    mem = get_process_memory_mb()
    target_dir = data_dir or Settings().data_dir
    data_bytes = 0
    file_count = 0
    if target_dir.exists():
        for root_dir, _, files in os.walk(target_dir):
            for fname in files:
                file_count += 1
                try:
                    data_bytes += (Path(root_dir) / fname).stat().st_size
                except OSError:
                    pass

    disk_free_gb = None
    try:
        anchor = target_dir if target_dir.exists() else Path.cwd()
        disk_free_gb = round(shutil.disk_usage(anchor).free / (1024.0**3), 2)
    except OSError:
        pass

    traced_current_kb = None
    traced_peak_kb = None
    if tracemalloc.is_tracing():
        cur_b, peak_b = tracemalloc.get_traced_memory()
        traced_current_kb = round(cur_b / 1024.0, 1)
        traced_peak_kb = round(peak_b / 1024.0, 1)

    return {
        "cpu_cores": os.cpu_count() or 1,
        "process_rss_mb": mem["rss_mb"],
        "process_peak_rss_mb": mem["peak_rss_mb"],
        "traced_heap_kb": traced_current_kb,
        "traced_peak_kb": traced_peak_kb,
        "db_ping_ms": db_ms,
        "postgis_query_ms": postgis_ms,
        "postgis_version": str(postgis_ver),
        "raster_cache_mb": round(data_bytes / 1048576.0, 3),
        "raster_cache_files": file_count,
        "disk_free_gb": disk_free_gb,
        "gpu_required": False,
    }


def compute_validation_metrics(samples: list[dict[str, Any]], farms: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute held-out evaluation error rates strictly excluding 'unknown' and training splits."""
    eval_samples = [s for s in samples if s["dataset_split"] == "evaluation"]
    train_samples = [s for s in samples if s["dataset_split"] == "training"]

    unknown_excluded = sum(1 for s in eval_samples if s["ground_outcome"] == "unknown")
    labeled_eval = [s for s in eval_samples if s["ground_outcome"] != "unknown"]

    tp = sum(1 for s in labeled_eval if s["predicted_flagged"] and s["ground_outcome"] == "confirmed_issue")
    fp = sum(1 for s in labeled_eval if s["predicted_flagged"] and s["ground_outcome"] == "no_issue_normal")
    fn = sum(1 for s in labeled_eval if (not s["predicted_flagged"]) and s["ground_outcome"] == "confirmed_issue")
    tn = sum(1 for s in labeled_eval if (not s["predicted_flagged"]) and s["ground_outcome"] == "no_issue_normal")

    flagged_sampled = sum(1 for s in eval_samples if s["sample_group"] == "flagged_patch")
    typical_sampled = sum(1 for s in eval_samples if s["sample_group"] == "typical_patch")

    eval_farm_ids = {str(s["farm_id"]) for s in labeled_eval}
    eval_season_ids = {str(s["season_id"]) for s in labeled_eval if s.get("season_id")}
    train_farm_ids = {str(f["id"]) for f in farms if f.get("split_role") == "training"} | {
        str(s["farm_id"]) for s in train_samples
    }
    eval_designated_farms = sum(1 for f in farms if f.get("split_role") == "evaluation")
    consented_farms = sum(1 for f in farms if f.get("consent_recorded"))

    false_discovery_rate = round(fp / (tp + fp), 4) if (tp + fp) > 0 else None
    missed_case_rate = round(fn / (tp + fn), 4) if (tp + fn) > 0 else None
    sensitivity = round(tp / (tp + fn), 4) if (tp + fn) > 0 else None
    specificity = round(tn / (tn + fp), 4) if (tn + fp) > 0 else None

    adequate = (
        len(eval_farm_ids) >= MIN_EVAL_FARMS
        and len(labeled_eval) >= MIN_EVAL_LABELED
        and len(eval_season_ids) >= MIN_EVAL_SEASONS
    )

    untested_claims = [
        "Real smallholder field sensitivity, specificity and false-alarm rates across held-out seasons",
        "Causal attribution (distinguishing pest, disease, nutrient deficiency, or irrigation faults without field checks)",
        "Supervised XGBoost classification performance (training deferred until held-out labeled dataset threshold is met)",
        "In-field voice transcription accuracy across regional dialects in noisy outdoor environments",
        "Long-horizon unattended monitoring uptime across multi-month seasonal growth",
    ]
    known_limitations = [
        "Moderate 10 m / 20 m Sentinel-2 pixels mix narrow plot edges and smallholder intercrops.",
        "Optical comparisons depend on cloud-free gaps; Sentinel-1 radar backscatter mixes soil moisture, roughness, and canopy structure.",
        "Resourcesat-2A LISS-IV (5.8 m) and EnMAP (30 m) asset downloads remain credential-gated (`blocked`) at ₹0 constraint.",
        "No external farmer participants were timed in live 10-second field comprehension trials during offline synthetic verification.",
    ]

    return {
        "release_classification": "pilot_evaluated" if adequate else "research_prototype",
        "effectiveness_claims_open": not adequate,
        "summary": (
            "Held-out field validation thresholds met."
            if adequate
            else (
                "Classified as a research prototype: held-out real field observations are below minimum pilot thresholds "
                f"({len(eval_farm_ids)}/{MIN_EVAL_FARMS} labeled evaluation farms, "
                f"{len(labeled_eval)}/{MIN_EVAL_LABELED} known labeled patches, "
                f"{len(eval_season_ids)}/{MIN_EVAL_SEASONS} seasons). Effectiveness claims remain open."
            )
        ),
        "sample_sizes": {
            "total_farms": len(farms),
            "consented_farms": consented_farms,
            "evaluation_designated_farms": eval_designated_farms,
            "training_designated_farms": len(train_farm_ids),
            "evaluation_total_samples": len(eval_samples),
            "evaluation_labeled_samples": len(labeled_eval),
            "evaluation_unknown_excluded": unknown_excluded,
            "evaluation_flagged_sampled": flagged_sampled,
            "evaluation_typical_sampled": typical_sampled,
            "evaluation_labeled_farms": len(eval_farm_ids),
            "evaluation_labeled_seasons": len(eval_season_ids),
            "training_samples_isolated": len(train_samples),
        },
        "thresholds": {
            "min_eval_farms": MIN_EVAL_FARMS,
            "min_eval_labeled": MIN_EVAL_LABELED,
            "min_eval_seasons": MIN_EVAL_SEASONS,
            "adequate": adequate,
        },
        "confusion_matrix": {
            "true_positives": tp,
            "false_alarms": fp,
            "missed_cases": fn,
            "verified_stable": tn,
            "unknown_excluded": unknown_excluded,
        },
        "rates": {
            "false_discovery_rate": false_discovery_rate,
            "missed_case_rate": missed_case_rate,
            "sensitivity": sensitivity,
            "specificity": specificity,
        },
        "untested_claims": untested_claims,
        "known_limitations": known_limitations,
    }


def record_validation_sample(
    conn,
    *,
    farm: dict[str, Any],
    farmer_id: UUID,
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Persist a consented validation sample while enforcing train/evaluation split isolation."""
    if not farm.get("consent_recorded"):
        raise HTTPException(
            422,
            "Record explicit farmer consent on this farm before saving field validation observations.",
        )
    if not payload.get("consent_granted"):
        raise HTTPException(422, "Explicit permission (consent_granted=true) is required.")

    farm_split = farm.get("split_role") or "evaluation"
    req_split = payload.get("dataset_split") or ("training" if farm_split == "training" else "evaluation")
    if farm_split == "unassigned":
        raise HTTPException(
            422,
            "Assign the farm as an evaluation or training farm before recording validation samples.",
        )
    if farm_split != req_split:
        raise HTTPException(
            422,
            f"Split isolation error: farm split_role is '{farm_split}', cannot save a '{req_split}' sample on this farm.",
        )

    for rel_table, col, label in (
        ("seasons", "season_id", "Season"),
        ("analyses", "analysis_id", "Analysis"),
        ("inspections", "inspection_id", "Inspection"),
    ):
        val = payload.get(col)
        if val is not None:
            found = conn.execute(
                f"SELECT id FROM {rel_table} WHERE id = %s AND farm_id = %s",
                (val, farm["id"]),
            ).fetchone()
            if not found:
                raise HTTPException(404, f"{label} not found for this farm.")

    if payload.get("zone_id") is not None:
        z_ok = conn.execute(
            """
            SELECT z.id FROM zones z
            JOIN analyses a ON a.id = z.analysis_id
            WHERE z.id = %s AND a.farm_id = %s
            """,
            (payload["zone_id"], farm["id"]),
        ).fetchone()
        if not z_ok:
            raise HTTPException(404, "Zone not found for this farm.")

    return conn.execute(
        """
        INSERT INTO validation_samples (
            farm_id, season_id, analysis_id, zone_id, inspection_id, farmer_id,
            consent_granted, dataset_split, sample_group, predicted_flagged,
            scene_date, visit_date, crop_stage, ground_outcome, notes
        )
        VALUES (%s, %s, %s, %s, %s, %s, true, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING id, farm_id, season_id, analysis_id, zone_id, inspection_id,
                  consent_granted, dataset_split, sample_group, predicted_flagged,
                  scene_date, visit_date, crop_stage, ground_outcome, notes, created_at
        """,
        (
            farm["id"],
            payload.get("season_id"),
            payload.get("analysis_id"),
            payload.get("zone_id"),
            payload.get("inspection_id"),
            farmer_id,
            req_split,
            payload["sample_group"],
            payload["predicted_flagged"],
            payload.get("scene_date"),
            payload["visit_date"],
            payload.get("crop_stage"),
            payload.get("ground_outcome"),
            payload.get("notes"),
        ),
    ).fetchone()


def build_validation_report(conn, user_id: UUID) -> dict[str, Any]:
    """Assemble owner-scoped Phase 9 validation metrics, prototype status & laptop resource telemetry."""
    farms = conn.execute(
        """
        SELECT id, name, split_role, consent_recorded, consent_note, consented_at
        FROM farms
        WHERE owner_id = %s
        ORDER BY name, id
        """,
        (user_id,),
    ).fetchall()

    samples = conn.execute(
        """
        SELECT vs.id, vs.farm_id, vs.season_id, vs.analysis_id, vs.zone_id, vs.inspection_id,
               vs.consent_granted, vs.dataset_split, vs.sample_group, vs.predicted_flagged,
               vs.scene_date, vs.visit_date, vs.crop_stage, vs.ground_outcome, vs.notes, vs.created_at
        FROM validation_samples vs
        JOIN farms f ON f.id = vs.farm_id
        WHERE f.owner_id = %s
        ORDER BY vs.visit_date DESC, vs.created_at DESC
        """,
        (user_id,),
    ).fetchall()

    metrics = compute_validation_metrics(samples, farms)
    resources = measure_laptop_resources(conn)

    return {
        **metrics,
        "laptop_resources": resources,
        "recent_samples": samples[:20],
    }
