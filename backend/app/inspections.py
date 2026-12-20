"""Owner-scoped Phase 5 inspection zones and farmer field-visit endpoints (Z02-Z03)."""
from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, HTTPException
from psycopg.rows import dict_row

from app.accounts import User
from app.analyses import _owned_analysis
from app.database import connect
from app.farms import owned
from app.models import InspectionCreate, InspectionUpdate, ZonesRequest
from app.monitoring import generate_alerts_for_analysis
from app.zones import CLASS_LABELS, build_zones_for_analysis

router = APIRouter(tags=["Inspections"])


def _fetch_zones_payload(conn, analysis_row: dict[str, Any]) -> dict[str, Any]:
    rows = conn.execute(
        """
        SELECT id, zone_class, is_overlay, area_m2, evidence,
               ST_AsGeoJSON(geometry, 7)::json AS geometry
        FROM zones
        WHERE analysis_id = %s
        ORDER BY is_overlay ASC,
                 CASE zone_class
                     WHEN 'check_first' THEN 1
                     WHEN 'moderate_decline' THEN 2
                     WHEN 'watch' THEN 3
                     WHEN 'stable' THEN 4
                     WHEN 'insufficient_data' THEN 5
                     ELSE 6
                 END,
                 area_m2 DESC
        """,
        (analysis_row["id"],),
    ).fetchall()

    items = [
        {
            "id": r["id"],
            "zone_class": r["zone_class"],
            "label": CLASS_LABELS.get(r["zone_class"], r["zone_class"]),
            "is_overlay": r["is_overlay"],
            "area_m2": round(float(r["area_m2"]), 2),
            "geometry": r["geometry"],
            "evidence": r["evidence"],
        }
        for r in rows
    ]
    return {
        "analysis_id": analysis_row["id"],
        "baseline_analysis_id": analysis_row.get("baseline_analysis_id"),
        "comparison_summary": analysis_row.get("comparison_summary") or {},
        "zones": items,
    }


@router.get("/api/analyses/{analysis_id}/zones")
def get_analysis_zones(analysis_id: UUID, user: User):
    """Return clipped priority zones, separate water overlay and area reconciliation."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        return _fetch_zones_payload(conn, row)


@router.post("/api/analyses/{analysis_id}/zones")
def compute_analysis_zones(analysis_id: UUID, data: ZonesRequest, user: User):
    """Build or recompute priority zones against a compatible baseline or with source exclusions."""
    with connect(row_factory=dict_row) as conn:
        _owned_analysis(conn, analysis_id, user)
        if data.baseline_analysis_id is not None:
            base = _owned_analysis(conn, data.baseline_analysis_id, user)
            if base["id"] == analysis_id:
                raise HTTPException(422, "Choose an earlier observation as the baseline.")
        build_zones_for_analysis(
            conn,
            analysis_id,
            baseline_analysis_id=data.baseline_analysis_id,
            exclude_sources=set(data.exclude_sources),
        )
        generate_alerts_for_analysis(conn, analysis_id)
        updated = _owned_analysis(conn, analysis_id, user)
        return _fetch_zones_payload(conn, updated)


@router.get("/api/farms/{farm_id}/inspections")
def list_inspections(farm_id: UUID, user: User):
    """List recorded farmer field visits for an owned farm, newest first."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return conn.execute(
            """
            SELECT id, farm_id, analysis_id, zone_id, visited_at, patch_label,
                   findings, condition_tag, follow_up, recovery_status, recovery_recorded_at, created_at
            FROM inspections
            WHERE farm_id = %s
            ORDER BY visited_at DESC, created_at DESC
            """,
            (farm_id,),
        ).fetchall()


@router.post("/api/farms/{farm_id}/inspections", status_code=201)
def create_inspection(farm_id: UUID, data: InspectionCreate, user: User):
    """Save a farmer's field-walk findings independently of future measurements."""
    findings = data.findings.strip()
    if not findings:
        raise HTTPException(422, "Enter what you observed in the field.")

    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        if data.analysis_id is not None:
            a_row = conn.execute(
                "SELECT id FROM analyses WHERE id = %s AND farm_id = %s",
                (data.analysis_id, farm_id),
            ).fetchone()
            if not a_row:
                raise HTTPException(404, "Analysis not found for this farm.")
        if data.zone_id is not None:
            z_row = conn.execute(
                """
                SELECT z.id FROM zones z
                JOIN analyses a ON a.id = z.analysis_id
                WHERE z.id = %s AND a.farm_id = %s
                """,
                (data.zone_id, farm_id),
            ).fetchone()
            if not z_row:
                raise HTTPException(404, "Zone not found for this farm.")

        return conn.execute(
            """
            INSERT INTO inspections (
                farm_id, analysis_id, zone_id, farmer_id, visited_at,
                patch_label, findings, condition_tag, follow_up, recovery_status,
                recovery_recorded_at
            )
            VALUES (%s, %s, %s, %s, COALESCE(%s, now()), %s, %s, %s, %s, %s,
                    CASE WHEN %s <> 'pending_recheck' THEN now() ELSE NULL END)
            RETURNING id, farm_id, analysis_id, zone_id, visited_at, patch_label,
                      findings, condition_tag, follow_up, recovery_status, recovery_recorded_at, created_at
            """,
            (
                farm_id,
                data.analysis_id,
                data.zone_id,
                user["id"],
                data.visited_at,
                data.patch_label.strip() if data.patch_label else None,
                findings,
                data.condition_tag,
                data.follow_up.strip() if data.follow_up else None,
                data.recovery_status,
                data.recovery_status,
            ),
        ).fetchone()


@router.patch("/api/inspections/{inspection_id}")
def update_inspection(inspection_id: UUID, data: InspectionUpdate, user: User):
    """Update recovery status or follow-up after subsequent satellite observations."""
    with connect(row_factory=dict_row) as conn:
        row = conn.execute(
            """
            SELECT i.*
            FROM inspections i
            JOIN farms f ON f.id = i.farm_id
            WHERE i.id = %s AND f.owner_id = %s
            """,
            (inspection_id, user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Inspection not found.")

        next_follow_up = (
            data.follow_up.strip() if data.follow_up is not None else row["follow_up"]
        )
        next_recovery = (
            data.recovery_status if data.recovery_status is not None else row["recovery_status"]
        )
        return conn.execute(
            """
            UPDATE inspections
            SET follow_up = %s,
                recovery_status = %s,
                recovery_recorded_at = CASE WHEN %s <> 'pending_recheck' THEN now() ELSE NULL END
            WHERE id = %s
            RETURNING id, farm_id, analysis_id, zone_id, visited_at, patch_label,
                      findings, condition_tag, follow_up, recovery_status, recovery_recorded_at, created_at
            """,
            (next_follow_up, next_recovery, next_recovery, inspection_id),
        ).fetchone()
