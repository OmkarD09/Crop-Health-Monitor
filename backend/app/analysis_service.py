"""Background multi-source satellite analysis orchestration and persistence (Phases 3 & 4)."""
from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any
from uuid import UUID

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.database import Settings, connect
from app.geospatial import (
    ALGORITHM_VERSION,
    STATUS_LABELS,
    IndexLayerOutput,
    ProcessedScene,
    process_scene_for_farm,
)
from app.hls_optical import Optical30mResult, PlanetaryComputerOptical30mProvider, evaluate_hls_landsat_30m
from app.providers_extra import evaluate_enmap, evaluate_resourcesat_liss4
from app.radar import PlanetaryComputerRadarProvider, RadarResult, evaluate_sentinel1
from app.satellite import EarthSearchProvider, ProviderError, SatelliteProvider, SceneCandidate

MAX_CANDIDATES_PER_JOB = 6
DEFAULT_SOURCES = ["sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap"]


def _analysis_dir(analysis_id: UUID) -> Path:
    base = Settings().data_dir.resolve() / "analyses" / str(analysis_id)
    base.mkdir(parents=True, exist_ok=True)
    return base


def _upsert_observation(
    conn,
    *,
    provider: str,
    product: str,
    scene_id: str,
    acquired_at: datetime,
    native_resolution_m: float,
    crs: str | None,
    cloud_cover: float | None,
    quality_meta: dict[str, Any],
    footprint: dict[str, Any] | None = None,
) -> UUID:
    row = conn.execute(
        """
        INSERT INTO observations (
            provider, product, scene_id, acquired_at, native_resolution_m, crs, cloud_cover, quality_meta, footprint
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (provider, product, scene_id) DO UPDATE SET
            cloud_cover = COALESCE(EXCLUDED.cloud_cover, observations.cloud_cover),
            quality_meta = EXCLUDED.quality_meta,
            footprint = COALESCE(EXCLUDED.footprint, observations.footprint)
        RETURNING id
        """,
        (
            provider,
            product,
            scene_id,
            acquired_at,
            native_resolution_m,
            crs,
            cloud_cover,
            Jsonb(quality_meta),
            Jsonb(footprint) if footprint is not None else None,
        ),
    ).fetchone()
    return row["id"]


def _upsert_s2_observation(conn, scene: SceneCandidate) -> UUID:
    return _upsert_observation(
        conn,
        provider=scene.provider,
        product=scene.product,
        scene_id=scene.scene_id,
        acquired_at=scene.acquired_at,
        native_resolution_m=scene.native_resolution_m,
        crs=scene.crs,
        cloud_cover=scene.cloud_cover,
        quality_meta=scene.quality_meta,
        footprint=getattr(scene, "footprint_geojson", None),
    )


def _save_layer_files(analysis_id: UUID, layer: IndexLayerOutput) -> tuple[str, str]:
    folder = _analysis_dir(analysis_id)
    rel_dir = f"analyses/{analysis_id}"
    png_name = f"{layer.layer_key}.png"
    grid_name = f"{layer.layer_key}_grid.json"

    (folder / png_name).write_bytes(layer.png_bytes)
    grid_payload = {
        "layer_key": layer.layer_key,
        "source": layer.source,
        "label": layer.label,
        "width": layer.width,
        "height": layer.height,
        "bounds_wgs84": layer.bounds_wgs84,
        "pixel_size_m": layer.native_resolution_m,
        "crs": layer.crs,
        "ndvi": layer.grid_values,
        "values": layer.grid_values,
        "status": layer.status_grid,
        "status_labels": {str(k): v for k, v in STATUS_LABELS.items()},
    }
    (folder / grid_name).write_text(json.dumps(grid_payload), encoding="utf-8")
    return f"{rel_dir}/{png_name}", f"{rel_dir}/{grid_name}"


def _persist_layer_rows(conn, analysis_id: UUID, layers: list[IndexLayerOutput]) -> None:
    for layer in layers:
        png_path, grid_path = _save_layer_files(analysis_id, layer)
        conn.execute(
            """
            INSERT INTO analysis_layers (
                analysis_id, layer_key, source, label, native_resolution_m,
                bounds_wgs84, stats, png_path, grid_path
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (analysis_id, layer_key) DO UPDATE SET
                stats = EXCLUDED.stats,
                png_path = EXCLUDED.png_path,
                grid_path = EXCLUDED.grid_path
            """,
            (
                analysis_id,
                layer.layer_key,
                layer.source,
                layer.label,
                layer.native_resolution_m,
                Jsonb(layer.bounds_wgs84),
                Jsonb(layer.stats),
                png_path,
                grid_path,
            ),
        )


def _save_s2_outputs(analysis_id: UUID, processed: ProcessedScene) -> tuple[str, str, str]:
    folder = _analysis_dir(analysis_id)
    rel_dir = f"analyses/{analysis_id}"

    (folder / "visible.png").write_bytes(processed.visible_png)
    (folder / "ndvi.png").write_bytes(processed.ndvi_png)
    grid_payload = {
        "layer_key": "ndvi",
        "source": "sentinel-2",
        "label": "NDVI · Greenness (10 m)",
        "width": processed.width,
        "height": processed.height,
        "bounds_wgs84": processed.bounds_wgs84,
        "pixel_size_m": processed.pixel_size_m,
        "crs": processed.crs,
        "ndvi": processed.ndvi_grid,
        "values": processed.ndvi_grid,
        "status": processed.status_grid,
        "status_labels": {str(k): v for k, v in STATUS_LABELS.items()},
    }
    (folder / "grid.json").write_text(json.dumps(grid_payload), encoding="utf-8")
    return f"{rel_dir}/visible.png", f"{rel_dir}/ndvi.png", f"{rel_dir}/grid.json"


def _build_advisory(
    state: str,
    scene: SceneCandidate | None,
    processed: ProcessedScene | None,
    reason: str | None,
    radar_result: RadarResult | None = None,
    hls_result: Optical30mResult | None = None,
) -> str:
    radar_ready = radar_result is not None and radar_result.status == "ready"
    hls_ready = hls_result is not None and hls_result.status in {"ready", "partial"} and hls_result.layer is not None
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

    if scene is None or processed is None:
        if hls_ready and hls_result is not None and hls_result.scene is not None:
            col = hls_result.scene.collection.upper()
            obs_d = hls_result.scene.acquired_at.strftime("%Y-%m-%d")
            radar_msg = " Sentinel-1 radar layers are also shown separately." if radar_ready else ""
            return (
                f"Sentinel-2 10 m was unavailable or cloudy, so 30 m {col} backup ({obs_d}) is shown "
                f"strictly at native 30 m resolution.{radar_msg}"
            )
        if radar_ready:
            return (
                "Optical Sentinel-2 imagery was unavailable or cloudy in this window, "
                "but geometry-matched Sentinel-1 radar is available. Radar backscatter reflects "
                "moisture, roughness and structure separately from optical greenness."
            )
        return "Analysis completed with limited coverage."

    pct = round(processed.coverage_fraction * 100)
    obs_date = scene.acquired_at.strftime("%Y-%m-%d")
    radar_suffix = (
        " Sentinel-1 radar layers are also available separately."
        if radar_ready
        else ""
    )
    if state == "partial":
        return (
            f"Captured {obs_date}: {pct}% of your field was clear and {100 - pct}% is unknown "
            "due to clouds, shadows or invalid pixels. Check the clear areas; a second date is "
            f"needed to confirm whether greenness is changing.{radar_suffix}"
        )
    return (
        f"Captured {obs_date}: {pct}% of your field is visible with NDVI from "
        f"{processed.ndvi_min:.2f} to {processed.ndvi_max:.2f} (median {processed.ndvi_median:.2f}). "
        f"One date shows spatial differences across the field; a later date is needed to confirm a change.{radar_suffix}"
    )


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


def run_analysis(
    analysis_id: UUID,
    provider: SatelliteProvider | None = None,
    radar_provider: PlanetaryComputerRadarProvider | None = None,
    optical_30m_provider: PlanetaryComputerOptical30mProvider | None = None,
    run_extra_sources: bool | None = None,
) -> None:
    """Execute a multi-source satellite analysis job and persist results or safe failures."""
    sat_provider = provider or EarthSearchProvider()
    evaluate_extras = (provider is None) if run_extra_sources is None else run_extra_sources

    with connect(row_factory=dict_row) as conn:
        job = conn.execute(
            """
            UPDATE analyses
            SET state = 'running', started_at = now()
            WHERE id = %s AND state IN ('queued', 'running')
            RETURNING id, farm_id, boundary_version, start_date, end_date, field_area_m2,
                      summary, target_provider, target_product, target_scene_id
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

    job_summary = job["summary"] or {}
    target_scene_id = job.get("target_scene_id") or job_summary.get("target_scene_id")
    cloud_limit = float(job_summary.get("cloud_cover_max", 90))
    include_sources = list(job_summary.get("include_sources") or (DEFAULT_SOURCES if evaluate_extras else ["sentinel-2"]))
    if not evaluate_extras and radar_provider is None:
        include_sources = ["sentinel-2"]

    field_area_m2 = float(boundary["area_m2"])
    polygon_geojson: dict[str, Any] = boundary["polygon"]
    sources_status: dict[str, Any] = {}

    # 1. Optical Sentinel-2 (S01/S02 + D01)
    chosen_scene: SceneCandidate | None = None
    chosen_result: ProcessedScene | None = None
    intersecting_scenes: list[SceneCandidate] = []
    targeted_candidate: SceneCandidate | None = None
    s2_error: ProviderError | None = None
    s2_reason: str | None = None

    if "sentinel-2" in include_sources:
        try:
            if target_scene_id:
                resolved_scene: SceneCandidate | None = None
                if hasattr(sat_provider, "resolve_scene_by_id"):
                    resolved_scene = sat_provider.resolve_scene_by_id(target_scene_id, polygon_geojson)
                if resolved_scene is None:
                    if hasattr(sat_provider, "search_scenes_with_meta"):
                        candidates, _meta = sat_provider.search_scenes_with_meta(
                            geometry=polygon_geojson,
                            start_date=job["start_date"],
                            end_date=job["end_date"],
                            max_cloud_cover=100.0,
                        )
                    else:
                        candidates = sat_provider.search_scenes(
                            geometry=polygon_geojson,
                            start_date=job["start_date"],
                            end_date=job["end_date"],
                            max_cloud_cover=100.0,
                        )
                    resolved_scene = next((s for s in candidates if s.scene_id == target_scene_id), None)

                if resolved_scene is None:
                    raise ProviderError(
                        "selected_scene_unavailable",
                        f"Selected satellite scene '{target_scene_id}' is unavailable from the catalog.",
                    )

                targeted_candidate = resolved_scene
                result = process_scene_for_farm(resolved_scene, polygon_geojson, field_area_m2)
                if result is not None:
                    intersecting_scenes.append(resolved_scene)
                    if result.coverage_fraction > 0.0:
                        chosen_scene = resolved_scene
                        chosen_result = result
            else:
                if hasattr(sat_provider, "search_scenes_with_meta"):
                    candidates, _meta = sat_provider.search_scenes_with_meta(
                        geometry=polygon_geojson,
                        start_date=job["start_date"],
                        end_date=job["end_date"],
                        max_cloud_cover=cloud_limit,
                    )
                else:
                    candidates = sat_provider.search_scenes(
                        geometry=polygon_geojson,
                        start_date=job["start_date"],
                        end_date=job["end_date"],
                        max_cloud_cover=cloud_limit,
                    )
                for scene in candidates[:MAX_CANDIDATES_PER_JOB]:
                    result = process_scene_for_farm(scene, polygon_geojson, field_area_m2)
                    if result is None:
                        continue
                    intersecting_scenes.append(scene)
                    if result.coverage_fraction > 0.0:
                        chosen_scene = scene
                        chosen_result = result
                        break
            if chosen_scene is not None and chosen_result is not None:
                s2_state = "ready" if chosen_result.coverage_fraction >= 0.95 else "partial"
                sources_status["sentinel-2"] = {
                    "source": "sentinel-2",
                    "status": s2_state,
                    "scene_id": chosen_scene.scene_id,
                    "observed_at": chosen_scene.acquired_at.isoformat(),
                    "resolution_m": chosen_result.pixel_size_m,
                    "coverage_fraction": round(chosen_result.coverage_fraction, 4),
                    "indices": ["ndvi", *[l.layer_key for l in chosen_result.extra_layers]],
                }
            else:
                s2_reason = "cloud_or_shadow" if (intersecting_scenes or targeted_candidate is not None) else "no_scenes_in_window"
                sources_status["sentinel-2"] = {
                    "source": "sentinel-2",
                    "status": "no_data",
                    "resolution_m": 10.0,
                    "reason": s2_reason,
                    **({"scene_id": target_scene_id} if target_scene_id else {}),
                    "note": "No clear Sentinel-2 pixels covered this field in the selected scene or date window.",
                }
        except ProviderError as exc:
            s2_error = exc
            sources_status["sentinel-2"] = {
                "source": "sentinel-2",
                "status": "failed",
                "resolution_m": 10.0,
                "reason": exc.code,
                **({"scene_id": target_scene_id} if target_scene_id else {}),
                "note": exc.message,
            }
        except Exception:
            s2_error = ProviderError("processing_error", "Analysis failed unexpectedly. Please try again.")
            sources_status["sentinel-2"] = {
                "source": "sentinel-2",
                "status": "failed",
                "resolution_m": 10.0,
                "reason": "processing_error",
                **({"scene_id": target_scene_id} if target_scene_id else {}),
                "note": s2_error.message,
            }

    # 2. Radar Sentinel-1 (D02)
    radar_result: RadarResult | None = None
    if "sentinel-1" in include_sources and (evaluate_extras or radar_provider is not None):
        radar_result = evaluate_sentinel1(
            polygon_geojson, job["start_date"], job["end_date"], provider=radar_provider
        )
        sources_status["sentinel-1"] = {"source": "sentinel-1", **radar_result.summary}

    # 3. Optional 30 m HLS / Landsat cloud backup when Sentinel-2 found no usable clear pixels
    include_hls = bool(job_summary.get("include_hls_fallback")) or optical_30m_provider is not None
    hls_result: Optical30mResult | None = None
    if chosen_result is None and include_hls:
        hls_result = evaluate_hls_landsat_30m(
            polygon_geojson, job["start_date"], job["end_date"], provider=optical_30m_provider
        )
        sources_status["hls-landsat"] = hls_result.summary

    # 4. Resourcesat-2A LISS-IV (D03) & EnMAP 30 m (D04)
    if evaluate_extras and "resourcesat-2a-liss4" in include_sources:
        sources_status["resourcesat-2a-liss4"] = evaluate_resourcesat_liss4(
            polygon_geojson, job["start_date"], job["end_date"]
        )
    if evaluate_extras and "enmap" in include_sources:
        sources_status["enmap"] = evaluate_enmap(
            polygon_geojson, job["start_date"], job["end_date"]
        )

    radar_has_layers = radar_result is not None and radar_result.status == "ready" and bool(radar_result.layers)
    hls_has_layers = (
        hls_result is not None
        and hls_result.status in {"ready", "partial"}
        and hls_result.layer is not None
    )

    # Pure failure when primary optical failed and either a specific scene was targeted or no fallback/radar layers exist.
    if chosen_result is None and s2_error is not None and (target_scene_id or (not radar_has_layers and not hls_has_layers)):
        with connect(row_factory=dict_row) as conn:
            conn.execute(
                """
                UPDATE analyses
                SET state = 'failed', error_code = %s, error_message = %s,
                    sources_status = %s, completed_at = now()
                WHERE id = %s
                """,
                (s2_error.code, s2_error.message, Jsonb(sources_status), analysis_id),
            )
        return

    # Pure no_data when neither optical nor fallback/radar produced usable layers.
    if chosen_result is None and not radar_has_layers and not hls_has_layers:
        reason = s2_reason or "no_scenes_in_window"
        advisory = _build_advisory("no_data", None, None, reason, radar_result, hls_result)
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
            checked_list = intersecting_scenes[:3] if intersecting_scenes else ([targeted_candidate] if targeted_candidate else [])
            for checked_scene in checked_list:
                obs_id = _upsert_s2_observation(conn, checked_scene)
                conn.execute(
                    """
                    INSERT INTO analysis_observations (analysis_id, observation_id, role)
                    VALUES (%s, %s, 'checked_no_data')
                    ON CONFLICT DO NOTHING
                    """,
                    (analysis_id, obs_id),
                )
            no_data_summary = {"reason": reason, "advisory": advisory, "sources": sources_meta}
            if target_scene_id:
                no_data_summary["target_scene_id"] = target_scene_id
            conn.execute(
                """
                UPDATE analyses
                SET state = 'no_data', coverage_fraction = 0.0,
                    valid_area_m2 = 0.0, unknown_area_m2 = %s, field_area_m2 = %s,
                    summary = %s, sources_status = %s, completed_at = now()
                WHERE id = %s
                """,
                (
                    field_area_m2,
                    field_area_m2,
                    Jsonb(no_data_summary),
                    Jsonb(sources_status),
                    analysis_id,
                ),
            )
        return

    # Persist optical and/or radar layers.
    if chosen_result is not None and chosen_scene is not None:
        state = "ready" if chosen_result.coverage_fraction >= 0.95 else "partial"
        advisory = _build_advisory(state, chosen_scene, chosen_result, None, radar_result)
        vis_path, ndvi_path, grid_path = _save_s2_outputs(analysis_id, chosen_result)
        extra_to_persist = list(chosen_result.extra_layers)
        if radar_has_layers and radar_result is not None:
            extra_to_persist.extend(radar_result.layers)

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
        coverage_fraction = chosen_result.coverage_fraction
        valid_area_m2 = chosen_result.valid_area_m2
        unknown_area_m2 = chosen_result.unknown_area_m2
        ndvi_min = chosen_result.ndvi_min
        ndvi_max = chosen_result.ndvi_max
        ndvi_mean = chosen_result.ndvi_mean
        ndvi_median = chosen_result.ndvi_median
    else:
        # Sentinel-2 cloudy/unavailable, but 30 m HLS/Landsat and/or Sentinel-1 radar succeeded.
        state = "partial"
        advisory = _build_advisory(state, None, None, s2_reason, radar_result, hls_result)
        vis_path = ndvi_path = grid_path = None
        extra_to_persist = []
        if hls_has_layers and hls_result is not None and hls_result.layer is not None:
            extra_to_persist.append(hls_result.layer)
        if radar_has_layers and radar_result is not None:
            extra_to_persist.extend(radar_result.layers)
        first_layer = extra_to_persist[0]
        summary_payload = {
            "advisory": advisory,
            "resolution_m": first_layer.native_resolution_m,
            "crs": first_layer.crs,
            "width": first_layer.width,
            "height": first_layer.height,
            "bounds_wgs84": first_layer.bounds_wgs84,
            "algorithm_version": ALGORITHM_VERSION,
        }
        valid_frac = float(first_layer.stats.get("valid_fraction") or 0.0)
        coverage_fraction = valid_frac
        valid_area_m2 = valid_frac * field_area_m2
        unknown_area_m2 = field_area_m2 - valid_area_m2
        if hls_has_layers and hls_result is not None and hls_result.layer is not None:
            st = hls_result.layer.stats
            ndvi_min, ndvi_max, ndvi_mean, ndvi_median = st.get("min"), st.get("max"), st.get("mean"), st.get("median")
        else:
            ndvi_min = ndvi_max = ndvi_mean = ndvi_median = None

    with connect(row_factory=dict_row) as conn:
        if chosen_scene is not None:
            obs_id = _upsert_s2_observation(conn, chosen_scene)
            conn.execute(
                """
                INSERT INTO analysis_observations (analysis_id, observation_id, role)
                VALUES (%s, %s, 'primary')
                ON CONFLICT DO NOTHING
                """,
                (analysis_id, obs_id),
            )
        elif targeted_candidate is not None:
            obs_id = _upsert_s2_observation(conn, targeted_candidate)
            conn.execute(
                """
                INSERT INTO analysis_observations (analysis_id, observation_id, role)
                VALUES (%s, %s, 'checked_no_data')
                ON CONFLICT DO NOTHING
                """,
                (analysis_id, obs_id),
            )
        if hls_has_layers and hls_result is not None and hls_result.scene is not None:
            hscene = hls_result.scene
            hobs_id = _upsert_observation(
                conn,
                provider=hscene.provider,
                product=hscene.collection,
                scene_id=hscene.scene_id,
                acquired_at=hscene.acquired_at,
                native_resolution_m=float(hls_result.layer.native_resolution_m) if hls_result.layer else 30.0,
                crs=hscene.crs,
                cloud_cover=hscene.cloud_cover,
                quality_meta={"qa_kind": hscene.qa_kind, "adequacy": hls_result.adequacy},
            )
            conn.execute(
                """
                INSERT INTO analysis_observations (analysis_id, observation_id, role)
                VALUES (%s, %s, 'optical_30m_fallback')
                ON CONFLICT DO NOTHING
                """,
                (analysis_id, hobs_id),
            )
        if radar_has_layers and radar_result is not None and radar_result.primary_scene is not None:
            for role, rscene in [("radar_primary", radar_result.primary_scene), ("radar_baseline", radar_result.baseline_scene)]:
                if rscene is None:
                    continue
                robs_id = _upsert_observation(
                    conn,
                    provider=rscene.provider,
                    product=rscene.product,
                    scene_id=rscene.scene_id,
                    acquired_at=rscene.acquired_at,
                    native_resolution_m=rscene.native_resolution_m,
                    crs=rscene.crs,
                    cloud_cover=None,
                    quality_meta={
                        "orbit_state": rscene.orbit_state,
                        "relative_orbit": rscene.relative_orbit,
                        "instrument_mode": rscene.instrument_mode,
                        "polarizations": list(rscene.polarizations),
                    },
                )
                conn.execute(
                    """
                    INSERT INTO analysis_observations (analysis_id, observation_id, role)
                    VALUES (%s, %s, %s)
                    ON CONFLICT DO NOTHING
                    """,
                    (analysis_id, robs_id, role),
                )

        _persist_layer_rows(conn, analysis_id, extra_to_persist)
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
                sources_status = %s,
                visible_layer_path = %s,
                ndvi_layer_path = %s,
                inspection_data_path = %s,
                completed_at = %s
            WHERE id = %s
            """,
            (
                state,
                coverage_fraction,
                valid_area_m2,
                unknown_area_m2,
                field_area_m2,
                ndvi_min,
                ndvi_max,
                ndvi_mean,
                ndvi_median,
                Jsonb(summary_payload),
                Jsonb(sources_status),
                vis_path,
                ndvi_path,
                grid_path,
                datetime.now(timezone.utc),
                analysis_id,
            ),
        )
        from app.monitoring import generate_alerts_for_analysis
        from app.zones import build_zones_for_analysis

        build_zones_for_analysis(conn, analysis_id)
        generate_alerts_for_analysis(conn, analysis_id)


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
