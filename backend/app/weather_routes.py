"""Owner-scoped Phase 7 weather, monitoring check, alert and timeline routes (W01-W03)."""
from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from psycopg.rows import dict_row

from app.accounts import User
from app.database import connect
from app.farms import owned
from app.monitoring import build_farm_timeline, get_monitoring_status, run_monitoring_check
from app.weather import get_farm_weather

router = APIRouter(tags=["Weather & Monitoring"])


@router.get("/api/farms/{farm_id}/weather")
def get_weather(farm_id: UUID, user: User, refresh: bool = Query(default=False)):
    """Return attributed weather observations and forecast for an owned farm."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return get_farm_weather(conn, farm_id, force_refresh=refresh)


@router.get("/api/farms/{farm_id}/monitoring")
def get_monitoring(farm_id: UUID, user: User):
    """Return monitoring schedule status, last successful check and visible downtime."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return get_monitoring_status(conn, farm_id)


@router.post("/api/farms/{farm_id}/monitoring/check")
def trigger_monitoring_check(farm_id: UUID, user: User):
    """Run a bounded local monitoring check (weather + satellite catalog + alert deduplication)."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return run_monitoring_check(conn, farm_id)


@router.get("/api/farms/{farm_id}/timeline")
def get_timeline(farm_id: UUID, user: User, lang: Literal["en", "mr", "hi"] = Query(default="en")):
    """Return deduplicated alerts, completed farmer visits and measured recovery events."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return build_farm_timeline(conn, farm_id, lang=lang)


@router.patch("/api/alerts/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: UUID, user: User):
    """Mark an owned alert as acknowledged."""
    with connect(row_factory=dict_row) as conn:
        row = conn.execute(
            """
            UPDATE alerts a
            SET acknowledged = true, updated_at = now()
            FROM farms f
            WHERE a.id = %s AND f.id = a.farm_id AND f.owner_id = %s
            RETURNING a.id, a.acknowledged, a.updated_at
            """,
            (alert_id, user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Alert not found.")
        return row
