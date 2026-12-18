"""Owner-scoped analysis routes and protected satellite layer delivery (S03)."""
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
                "reason": "cloud_or_shadow" if o["role"] == "checked_no_data" else None,
            }
            for o in obs_rows
        ]
    return list((row.get("summary") or {}).get("sources") or [])


def _serialize_analysis(conn, row: dict[str, Any]) -> dict[str, Any]:
    summary = row.get("summary") or {}
    layers = None
    if row["state"] in {"ready", "partial"} and row.get("visible_layer_path") and row.get("ndvi_layer_path"):
        layers = {
            "visible_url": f"/api/analyses/{row['id']}/layers/visible.png",
            "ndvi_url": f"/api/analyses/{row['id']}/layers/ndvi.png",
            "grid_url": f"/api/analyses/{row['id']}/grid",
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
        "exclusions": summary.get("exclusions"),
        "layers": layers,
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
    """Queue a Sentinel-2 analysis for an owned farm and date window."""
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
                Jsonb({"cloud_cover_max": data.cloud_cover_max}),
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


@router.get("/api/analyses/{analysis_id}/layers/{layer_name}")
def get_analysis_layer(
    analysis_id: UUID,
    layer_name: Literal["visible.png", "ndvi.png"],
    user: User,
):
    """Serve a protected PNG overlay only to the owning farmer."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
    column = "visible_layer_path" if layer_name == "visible.png" else "ndvi_layer_path"
    path = resolve_protected_file(row.get(column))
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
