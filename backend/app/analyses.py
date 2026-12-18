"""Owner-scoped analysis routes and protected satellite layer delivery (Phases 3 & 4)."""
from __future__ import annotations

import json
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, Response
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.accounts import User
from app.analysis_service import resolve_protected_file, run_analysis
from app.database import connect
from app.farms import owned
from app.geospatial import ALGORITHM_VERSION
from app.models import AnalysisCreate

router = APIRouter(tags=["Analyses"])

LayerKey = Literal[
    "visible",
    "ndvi",
    "ndre",
    "ndmi",
    "ndwi",
    "evi",
    "savi",
    "radar_vh_vv",
    "radar_change",
    "optical_30m_ndvi",
]


def _owned_analysis(conn, analysis_id: UUID, user: dict[str, Any]) -> dict[str, Any]:
    row = conn.execute(
        """
        SELECT a.*
        FROM analyses a
        JOIN farms f ON f.id = a.farm_id
        WHERE a.id = %s AND f.owner_id = %s
        """,
        (analysis_id, user["id"]),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Analysis not found.")
    return row


def _fetch_sources(conn, row: dict[str, Any]) -> list[dict[str, Any]]:
    obs_rows = conn.execute(
        """
        SELECT o.provider, o.product, o.scene_id, o.acquired_at, o.native_resolution_m, o.crs, o.cloud_cover, ao.role
        FROM analysis_observations ao
        JOIN observations o ON o.id = ao.observation_id
        WHERE ao.analysis_id = %s
        ORDER BY o.acquired_at DESC
        """,
        (row["id"],),
    ).fetchall()
    if obs_rows:
        return [
            {
                "provider": o["provider"],
                "product": o["product"],
                "scene_id": o["scene_id"],
                "observed_at": o["acquired_at"],
                "native_resolution_m": o["native_resolution_m"],
                "crs": o["crs"],
                "cloud_cover": o["cloud_cover"],
                "reason": "cloud_or_shadow" if o["role"] == "checked_no_data" else o["role"],
            }
            for o in obs_rows
        ]
    return list((row.get("summary") or {}).get("sources") or [])


LAYER_QUALITY_NOTES: dict[str, str] = {
    "ndvi": "10 m native · Clouds, cloud shadows & invalid pixels masked via 20 m SCL.",
    "ndre": "20 m native · Uses B8A + B5 red-edge bands; narrow plots may mix field borders.",
    "ndmi": "20 m native · Canopy water index (B8A/B11); root-zone moisture requires field confirmation.",
    "ndwi": "10 m native · Open surface water signal (B3/B8); dense canopy can mask standing water.",
    "evi": "10 m native · Enhanced vegetation contrast (B8/B4/B2); masked pixels excluded.",
    "savi": "10 m native · Soil-adjusted vegetation index (L=0.5); useful in partial canopy.",
    "radar_vh_vv": "10 m RTC radar · Backscatter ratio reflects structure, roughness and soil moisture (not greenness).",
    "radar_change": "10 m RTC radar · Orbit-matched temporal ΔVH dB; moisture or tillage also shifts values.",
    "optical_30m_ndvi": "30 m native (HLS/Landsat) · Fmask/QA_PIXEL cloud-masked; requires >= 12 pure interior 30 m pixels.",
}


def _fetch_available_layers(conn, row: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    summary = row.get("summary") or {}
    sources_status = row.get("sources_status") or {}
    s2_obs_at = (sources_status.get("sentinel-2") or {}).get("observed_at")
    if row.get("ndvi_layer_path"):
        items.append(
            {
                "layer_key": "ndvi",
                "source": "sentinel-2",
                "label": "NDVI · Greenness (10 m)",
                "native_resolution_m": summary.get("resolution_m", 10.0),
                "observed_at": s2_obs_at,
                "coverage_fraction": round(float(row["coverage_fraction"]), 4),
                "quality_note": LAYER_QUALITY_NOTES["ndvi"],
                "image_url": f"/api/analyses/{row['id']}/layers/ndvi.png",
                "grid_url": f"/api/analyses/{row['id']}/grid",
                "bounds_wgs84": summary.get("bounds_wgs84"),
                "stats": {
                    "min": row["ndvi_min"],
                    "max": row["ndvi_max"],
                    "mean": row["ndvi_mean"],
                    "median": row["ndvi_median"],
                    "valid_fraction": round(float(row["coverage_fraction"]), 4),
                },
            }
        )

    extra_rows = conn.execute(
        """
        SELECT layer_key, source, label, native_resolution_m, bounds_wgs84, stats
        FROM analysis_layers
        WHERE analysis_id = %s
        ORDER BY CASE layer_key
            WHEN 'ndre' THEN 1
            WHEN 'ndmi' THEN 2
            WHEN 'ndwi' THEN 3
            WHEN 'evi' THEN 4
            WHEN 'savi' THEN 5
            WHEN 'radar_vh_vv' THEN 6
            WHEN 'radar_change' THEN 7
            WHEN 'optical_30m_ndvi' THEN 8
            ELSE 9
        END
        """,
        (row["id"],),
    ).fetchall()
    for er in extra_rows:
        src_key = er["source"]
        src_obs_at = (sources_status.get(src_key) or {}).get("observed_at") or s2_obs_at
        items.append(
            {
                "layer_key": er["layer_key"],
                "source": src_key,
                "label": er["label"],
                "native_resolution_m": er["native_resolution_m"],
                "observed_at": src_obs_at,
                "coverage_fraction": (er["stats"] or {}).get("valid_fraction"),
                "quality_note": LAYER_QUALITY_NOTES.get(
                    er["layer_key"],
                    f"{er['native_resolution_m']} m measurement; excluded/invalid pixels kept separate.",
                ),
                "image_url": f"/api/analyses/{row['id']}/layers/{er['layer_key']}.png",
                "grid_url": f"/api/analyses/{row['id']}/layers/{er['layer_key']}/grid",
                "bounds_wgs84": er["bounds_wgs84"],
                "stats": er["stats"],
            }
        )
    return items


def _serialize_analysis(conn, row: dict[str, Any]) -> dict[str, Any]:
    summary = row.get("summary") or {}
    sources_status = row.get("sources_status") or {}
    available_layers = _fetch_available_layers(conn, row) if row["state"] in {"ready", "partial"} else []

    contributing_sources: list[str] = []
    excluded_sources: list[dict[str, Any]] = []
    source_keys = ("sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap", "hls-landsat")
    for src_key in source_keys:
        info = sources_status.get(src_key)
        if not isinstance(info, dict):
            continue
        st = info.get("status")
        if st in {"ready", "partial"}:
            contributing_sources.append(src_key)
        else:
            excluded_sources.append(
                {
                    "source": src_key,
                    "status": st or "unavailable",
                    "reason": info.get("reason") or "unavailable",
                    "note": info.get("note") or "Source did not contribute usable pixels to this run.",
                }
            )
    four_source_combined = all(
        (sources_status.get(k) or {}).get("status") in {"ready", "partial"}
        for k in ("sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap")
    )

    layers = None
    if row["state"] in {"ready", "partial"} and (row.get("visible_layer_path") or available_layers):
        layers = {
            "visible_url": (
                f"/api/analyses/{row['id']}/layers/visible.png"
                if row.get("visible_layer_path")
                else None
            ),
            "ndvi_url": (
                f"/api/analyses/{row['id']}/layers/ndvi.png"
                if row.get("ndvi_layer_path")
                else None
            ),
            "grid_url": (
                f"/api/analyses/{row['id']}/grid"
                if row.get("inspection_data_path")
                else (available_layers[0]["grid_url"] if available_layers else None)
            ),
            "bounds_wgs84": summary.get("bounds_wgs84"),
            "resolution_m": summary.get("resolution_m"),
            "crs": summary.get("crs"),
        }

    ndvi_stats = None
    if row.get("ndvi_mean") is not None:
        ndvi_stats = {
            "min": row["ndvi_min"],
            "max": row["ndvi_max"],
            "mean": row["ndvi_mean"],
            "median": row["ndvi_median"],
        }

    return {
        "id": row["id"],
        "farm_id": row["farm_id"],
        "boundary_version": row["boundary_version"],
        "season_id": row["season_id"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "state": row["state"],
        "algorithm_version": row["algorithm_version"],
        "coverage_fraction": row["coverage_fraction"],
        "valid_area_m2": row["valid_area_m2"],
        "unknown_area_m2": row["unknown_area_m2"],
        "field_area_m2": row["field_area_m2"],
        "ndvi_stats": ndvi_stats,
        "sources": _fetch_sources(conn, row),
        "sources_status": sources_status,
        "contributing_sources": contributing_sources,
        "excluded_sources": excluded_sources,
        "four_source_combined": four_source_combined,
        "baseline_analysis_id": row.get("baseline_analysis_id"),
        "comparison_summary": row.get("comparison_summary") or {},
        "exclusions": summary.get("exclusions"),
        "layers": layers,
        "available_layers": available_layers,
        "advisory": summary.get("advisory"),
        "error": row.get("error_message"),
        "created_at": row["created_at"],
        "started_at": row["started_at"],
        "completed_at": row["completed_at"],
    }


@router.post("/api/farms/{farm_id}/analyses", status_code=202)
def create_analysis(
    farm_id: UUID,
    data: AnalysisCreate,
    user: User,
    background_tasks: BackgroundTasks,
):
    """Queue a Sentinel-2 / multi-source analysis for an owned farm and date window."""
    with connect(row_factory=dict_row) as conn:
        farm = owned(conn, farm_id, user)
        if data.season_id is not None:
            season = conn.execute(
                "SELECT id FROM seasons WHERE id = %s AND farm_id = %s",
                (data.season_id, farm_id),
            ).fetchone()
            if not season:
                raise HTTPException(404, "Season not found.")

        boundary = conn.execute(
            "SELECT area_m2 FROM boundaries WHERE farm_id = %s AND version = %s",
            (farm_id, farm["active_boundary_version"]),
        ).fetchone()
        field_area_m2 = float(boundary["area_m2"]) if boundary else 0.0

        row = conn.execute(
            """
            INSERT INTO analyses (
                farm_id, boundary_version, season_id, start_date, end_date,
                state, algorithm_version, coverage_fraction, valid_area_m2,
                unknown_area_m2, field_area_m2, summary
            )
            VALUES (%s, %s, %s, %s, %s, 'queued', %s, 0.0, 0.0, %s, %s, %s)
            RETURNING *
            """,
            (
                farm_id,
                farm["active_boundary_version"],
                data.season_id,
                data.start_date,
                data.end_date,
                ALGORITHM_VERSION,
                field_area_m2,
                field_area_m2,
                Jsonb(
                    {
                        "cloud_cover_max": data.cloud_cover_max,
                        "include_sources": data.include_sources,
                        "include_hls_fallback": data.include_hls_fallback,
                    }
                ),
            ),
        ).fetchone()
        result = _serialize_analysis(conn, row)

    background_tasks.add_task(run_analysis, row["id"])
    return result


@router.get("/api/farms/{farm_id}/analyses")
def list_farm_analyses(farm_id: UUID, user: User):
    """List past and active analyses for an owned farm, newest first."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        rows = conn.execute(
            "SELECT * FROM analyses WHERE farm_id = %s ORDER BY created_at DESC LIMIT 25",
            (farm_id,),
        ).fetchall()
        return [_serialize_analysis(conn, r) for r in rows]


@router.get("/api/analyses/{analysis_id}")
def get_analysis(analysis_id: UUID, user: User):
    """Return status, coverage, metadata and protected layer references for an owned analysis."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        return _serialize_analysis(conn, row)


@router.get("/api/analyses/{analysis_id}/layers/{layer_name}.png")
def get_analysis_layer(
    analysis_id: UUID,
    layer_name: LayerKey,
    user: User,
):
    """Serve any protected PNG overlay (optical or radar) only to the owning farmer."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        rel_path: str | None = None
        if layer_name == "visible":
            rel_path = row.get("visible_layer_path")
        elif layer_name == "ndvi":
            rel_path = row.get("ndvi_layer_path")
        else:
            layer_row = conn.execute(
                "SELECT png_path FROM analysis_layers WHERE analysis_id = %s AND layer_key = %s",
                (analysis_id, layer_name),
            ).fetchone()
            rel_path = layer_row["png_path"] if layer_row else None

    path = resolve_protected_file(rel_path)
    if not path:
        raise HTTPException(404, "Layer is not available.")
    return Response(content=path.read_bytes(), media_type="image/png")


@router.get("/api/analyses/{analysis_id}/grid")
def get_analysis_grid(analysis_id: UUID, user: User):
    """Serve aligned pixel NDVI and exclusion status values for point inspection."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
    path = resolve_protected_file(row.get("inspection_data_path"))
    if not path:
        raise HTTPException(404, "Inspection data is not available.")
    return json.loads(path.read_text(encoding="utf-8"))


@router.get("/api/analyses/{analysis_id}/layers/{layer_name}/grid")
def get_named_layer_grid(
    analysis_id: UUID,
    layer_name: LayerKey,
    user: User,
):
    """Serve inspection grid values for a specific Phase 4 optical or radar layer."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        if layer_name == "ndvi":
            rel_path = row.get("inspection_data_path")
        else:
            layer_row = conn.execute(
                "SELECT grid_path FROM analysis_layers WHERE analysis_id = %s AND layer_key = %s",
                (analysis_id, layer_name),
            ).fetchone()
            rel_path = layer_row["grid_path"] if layer_row else None

    path = resolve_protected_file(rel_path)
    if not path:
        raise HTTPException(404, "Inspection data is not available.")
    return json.loads(path.read_text(encoding="utf-8"))
