"""Background Sentinel-2 analysis orchestration and persistence (S01-S03)."""
from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any
from uuid import UUID

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.database import Settings, connect
from app.geospatial import ALGORITHM_VERSION, STATUS_LABELS, ProcessedScene, process_scene_for_farm
from app.satellite import EarthSearchProvider, ProviderError, SatelliteProvider, SceneCandidate

MAX_CANDIDATES_PER_JOB = 6


def _analysis_dir(analysis_id: UUID) -> Path:
    base = Settings().data_dir.resolve() / "analyses" / str(analysis_id)
    base.mkdir(parents=True, exist_ok=True)
    return base


def _upsert_observation(conn, scene: SceneCandidate) -> UUID:
    row = conn.execute(
        """
        INSERT INTO observations (
            provider, product, scene_id, acquired_at, native_resolution_m, crs, cloud_cover, quality_meta
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (provider, product, scene_id) DO UPDATE SET
            cloud_cover = EXCLUDED.cloud_cover,
            quality_meta = EXCLUDED.quality_meta
        RETURNING id
        """,
        (
            scene.provider,
            scene.product,
            scene.scene_id,
            scene.acquired_at,
            scene.native_resolution_m,
            scene.crs,
            scene.cloud_cover,
            Jsonb(scene.quality_meta),
        ),
    ).fetchone()
    return row["id"]


def _build_advisory(state: str, scene: SceneCandidate | None, processed: ProcessedScene | None, reason: str | None) -> str:
    if state == "no_data":
        if reason == "cloud_or_shadow":
            return (
                "Matching Sentinel-2 passes were covered by clouds or shadows over your field. "
                "No clear vegetation reading is shown. Try widening your date window."
            )
        return (
            "No usable Sentinel-2 Level-2A image was found for this date window. "
            "Try selecting a wider range of dates."
        )

    assert scene is not None and processed is not None
    pct = round(processed.coverage_fraction * 100)
    obs_date = scene.acquired_at.strftime("%Y-%m-%d")
    if state == "partial":
        return (
            f"Captured {obs_date}: {pct}% of your field was clear and {100 - pct}% is unknown "
            "due to clouds, shadows or invalid pixels. Check the clear areas; a second date is "
            "needed to confirm whether greenness is changing."
        )
    return (
        f"Captured {obs_date}: {pct}% of your field is visible with NDVI from "
        f"{processed.ndvi_min:.2f} to {processed.ndvi_max:.2f} (median {processed.ndvi_median:.2f}). "
        "One date shows spatial differences across the field; a later date is needed to confirm a change."
    )


def _save_outputs(analysis_id: UUID, processed: ProcessedScene) -> tuple[str, str, str]:
    folder = _analysis_dir(analysis_id)
    rel_dir = f"analyses/{analysis_id}"

    (folder / "visible.png").write_bytes(processed.visible_png)
    (folder / "ndvi.png").write_bytes(processed.ndvi_png)
    grid_payload = {
        "width": processed.width,
        "height": processed.height,
        "bounds_wgs84": processed.bounds_wgs84,
        "pixel_size_m": processed.pixel_size_m,
        "crs": processed.crs,
        "ndvi": processed.ndvi_grid,
        "status": processed.status_grid,
        "status_labels": {str(k): v for k, v in STATUS_LABELS.items()},
    }
    (folder / "grid.json").write_text(json.dumps(grid_payload), encoding="utf-8")
    return f"{rel_dir}/visible.png", f"{rel_dir}/ndvi.png", f"{rel_dir}/grid.json"


def resolve_protected_file(rel_path: str | None) -> Path | None:
    """Resolve a stored relative path strictly inside the configured data directory."""
    if not rel_path:
        return None
    root = Settings().data_dir.resolve()
    candidate = (root / rel_path).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    return candidate if candidate.is_file() else None


def run_analysis(analysis_id: UUID, provider: SatelliteProvider | None = None) -> None:
    """Execute one queued satellite analysis job and persist results or safe failure."""
    sat_provider = provider or EarthSearchProvider()

    with connect(row_factory=dict_row) as conn:
        job = conn.execute(
            """
            UPDATE analyses
            SET state = 'running', started_at = now()
            WHERE id = %s AND state IN ('queued', 'running')
            RETURNING id, farm_id, boundary_version, start_date, end_date, field_area_m2, summary
            """,
            (analysis_id,),
        ).fetchone()
        if not job:
            return
        boundary = conn.execute(
            """
            SELECT area_m2, ST_AsGeoJSON(polygon, 15)::json AS polygon
            FROM boundaries
            WHERE farm_id = %s AND version = %s
            """,
            (job["farm_id"], job["boundary_version"]),
        ).fetchone()
        if not boundary:
            conn.execute(
                """
                UPDATE analyses
                SET state = 'failed', error_code = 'boundary_missing',
                    error_message = 'Saved farm boundary could not be loaded.', completed_at = now()
                WHERE id = %s
                """,
                (analysis_id,),
            )
            return

    cloud_limit = float((job["summary"] or {}).get("cloud_cover_max", 90))
    field_area_m2 = float(boundary["area_m2"])
    polygon_geojson: dict[str, Any] = boundary["polygon"]

    try:
        candidates = sat_provider.search_scenes(
            geometry=polygon_geojson,
            start_date=job["start_date"],
            end_date=job["end_date"],
            max_cloud_cover=cloud_limit,
        )

        chosen_scene: SceneCandidate | None = None
        chosen_result: ProcessedScene | None = None
        intersecting_scenes: list[SceneCandidate] = []

        for scene in candidates[:MAX_CANDIDATES_PER_JOB]:
            result = process_scene_for_farm(scene, polygon_geojson, field_area_m2)
            if result is None:
                continue
            intersecting_scenes.append(scene)
            if result.coverage_fraction > 0.0:
                chosen_scene = scene
                chosen_result = result
                break

        if chosen_scene is None or chosen_result is None:
            reason = "cloud_or_shadow" if intersecting_scenes else "no_scenes_in_window"
            advisory = _build_advisory("no_data", None, None, reason)
            sources_meta = [
                {
                    "provider": s.provider,
                    "product": s.product,
                    "scene_id": s.scene_id,
                    "observed_at": s.acquired_at.isoformat(),
                    "native_resolution_m": s.native_resolution_m,
                    "crs": s.crs,
                    "cloud_cover": s.cloud_cover,
                    "reason": "cloud_or_shadow",
                }
                for s in intersecting_scenes[:3]
            ] or [{"provider": sat_provider.name, "product": sat_provider.product, "observed_at": None, "reason": reason}]

            with connect(row_factory=dict_row) as conn:
                if intersecting_scenes:
                    obs_id = _upsert_observation(conn, intersecting_scenes[0])
                    conn.execute(
                        """
                        INSERT INTO analysis_observations (analysis_id, observation_id, role)
                        VALUES (%s, %s, 'checked_no_data')
                        ON CONFLICT DO NOTHING
                        """,
                        (analysis_id, obs_id),
                    )
                conn.execute(
                    """
                    UPDATE analyses
                    SET state = 'no_data', coverage_fraction = 0.0,
                        valid_area_m2 = 0.0, unknown_area_m2 = %s, field_area_m2 = %s,
                        summary = %s, completed_at = now()
                    WHERE id = %s
                    """,
                    (
                        field_area_m2,
                        field_area_m2,
                        Jsonb({"reason": reason, "advisory": advisory, "sources": sources_meta}),
                        analysis_id,
                    ),
                )
            return

        state = "ready" if chosen_result.coverage_fraction >= 0.95 else "partial"
        advisory = _build_advisory(state, chosen_scene, chosen_result, None)
        vis_path, ndvi_path, grid_path = _save_outputs(analysis_id, chosen_result)

        summary_payload = {
            "advisory": advisory,
            "resolution_m": chosen_result.pixel_size_m,
            "crs": chosen_result.crs,
            "width": chosen_result.width,
            "height": chosen_result.height,
            "bounds_wgs84": chosen_result.bounds_wgs84,
            "utm_area_m2": round(chosen_result.utm_area_m2, 3),
            "reconciliation_diff_pct": chosen_result.reconciliation_diff_pct,
            "exclusions": chosen_result.exclusions,
            "algorithm_version": ALGORITHM_VERSION,
        }

        with connect(row_factory=dict_row) as conn:
            obs_id = _upsert_observation(conn, chosen_scene)
            conn.execute(
                """
                INSERT INTO analysis_observations (analysis_id, observation_id, role)
                VALUES (%s, %s, 'primary')
                ON CONFLICT DO NOTHING
                """,
                (analysis_id, obs_id),
            )
            conn.execute(
                """
                UPDATE analyses
                SET state = %s,
                    coverage_fraction = %s,
                    valid_area_m2 = %s,
                    unknown_area_m2 = %s,
                    field_area_m2 = %s,
                    ndvi_min = %s,
                    ndvi_max = %s,
                    ndvi_mean = %s,
                    ndvi_median = %s,
                    summary = %s,
                    visible_layer_path = %s,
                    ndvi_layer_path = %s,
                    inspection_data_path = %s,
                    completed_at = %s
                WHERE id = %s
                """,
                (
                    state,
                    chosen_result.coverage_fraction,
                    chosen_result.valid_area_m2,
                    chosen_result.unknown_area_m2,
                    chosen_result.field_area_m2,
                    chosen_result.ndvi_min,
                    chosen_result.ndvi_max,
                    chosen_result.ndvi_mean,
                    chosen_result.ndvi_median,
                    Jsonb(summary_payload),
                    vis_path,
                    ndvi_path,
                    grid_path,
                    datetime.now(timezone.utc),
                    analysis_id,
                ),
            )
    except ProviderError as exc:
        with connect(row_factory=dict_row) as conn:
            conn.execute(
                """
                UPDATE analyses
                SET state = 'failed', error_code = %s, error_message = %s, completed_at = now()
                WHERE id = %s
                """,
                (exc.code, exc.message, analysis_id),
            )
    except Exception:
        with connect(row_factory=dict_row) as conn:
            conn.execute(
                """
                UPDATE analyses
                SET state = 'failed', error_code = 'processing_error',
                    error_message = 'Analysis failed unexpectedly. Please try again.',
                    completed_at = now()
                WHERE id = %s
                """,
                (analysis_id,),
            )


def recover_interrupted_analyses() -> None:
    """Mark any stale queued/running analyses from a prior process as failed so UI can retry."""
    try:
        with connect() as conn:
            conn.execute(
                """
                UPDATE analyses
                SET state = 'failed',
                    error_code = 'server_restarted',
                    error_message = 'Analysis was interrupted by a server restart. Please try again.',
                    completed_at = now()
                WHERE state IN ('queued', 'running')
                """
            )
    except Exception:
        # Startup should stay resilient even if the database is temporarily unreachable.
        pass
