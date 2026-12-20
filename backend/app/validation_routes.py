"""Owner-scoped Phase 9 field validation consent, observation samples & report routes (V01-V02)."""
from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter
from psycopg.rows import dict_row
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.accounts import User
from app.database import connect
from app.farms import owned
from app.validation import build_validation_report, record_validation_sample

router = APIRouter(tags=["Validation"])


class ValidationSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    split_role: Literal["evaluation", "training", "unassigned"] | None = None
    consent_recorded: bool | None = None
    consent_note: str | None = Field(default=None, max_length=300)


class ValidationSampleCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    season_id: UUID | None = None
    analysis_id: UUID | None = None
    zone_id: UUID | None = None
    inspection_id: UUID | None = None
    consent_granted: bool
    dataset_split: Literal["evaluation", "training"] | None = None
    sample_group: Literal["flagged_patch", "typical_patch"]
    predicted_flagged: bool
    scene_date: date | None = None
    visit_date: date
    crop_stage: str | None = Field(default=None, max_length=80)
    ground_outcome: Literal["confirmed_issue", "no_issue_normal", "unknown"]
    notes: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def clean_fields(self):
        if self.scene_date and self.visit_date < self.scene_date:
            raise ValueError("Visit date cannot be earlier than the satellite scene date it checks.")
        if self.crop_stage is not None:
            self.crop_stage = self.crop_stage.strip() or None
        if self.notes is not None:
            self.notes = self.notes.strip() or None
        return self


@router.patch("/api/farms/{farm_id}/validation-settings")
def update_validation_settings(farm_id: UUID, data: ValidationSettingsUpdate, user: User):
    """Update explicit farmer validation consent and evaluation/training split designation."""
    with connect(row_factory=dict_row) as conn:
        farm = owned(conn, farm_id, user)
        updates = data.model_dump(exclude_none=True)
        if not updates:
            return {
                "farm_id": farm["id"],
                "split_role": farm["split_role"],
                "consent_recorded": farm["consent_recorded"],
                "consent_note": farm["consent_note"],
                "consented_at": farm["consented_at"],
            }
        next_split = updates.get("split_role", farm["split_role"])
        next_consent = updates.get("consent_recorded", farm["consent_recorded"])
        next_note = (updates.get("consent_note") or "").strip() or farm.get("consent_note")
        row = conn.execute(
            """
            UPDATE farms
            SET split_role = %s,
                consent_recorded = %s,
                consent_note = %s,
                consented_at = CASE
                    WHEN %s AND consented_at IS NULL THEN now()
                    WHEN NOT %s THEN NULL
                    ELSE consented_at
                END
            WHERE id = %s AND owner_id = %s
            RETURNING id AS farm_id, split_role, consent_recorded, consent_note, consented_at
            """,
            (next_split, next_consent, next_note, next_consent, next_consent, farm_id, user["id"]),
        ).fetchone()
        return row


@router.get("/api/farms/{farm_id}/validation-samples")
def list_validation_samples(farm_id: UUID, user: User):
    """List recorded validation samples for an owned farm."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return conn.execute(
            """
            SELECT id, farm_id, season_id, analysis_id, zone_id, inspection_id,
                   consent_granted, dataset_split, sample_group, predicted_flagged,
                   scene_date, visit_date, crop_stage, ground_outcome, notes, created_at
            FROM validation_samples
            WHERE farm_id = %s
            ORDER BY visit_date DESC, created_at DESC
            """,
            (farm_id,),
        ).fetchall()


@router.post("/api/farms/{farm_id}/validation-samples", status_code=201)
def create_validation_sample(farm_id: UUID, data: ValidationSampleCreate, user: User):
    """Record a consented field validation sample for either flagged or typical patches."""
    with connect(row_factory=dict_row) as conn:
        farm = owned(conn, farm_id, user)
        return record_validation_sample(
            conn,
            farm=farm,
            farmer_id=user["id"],
            payload=data.model_dump(),
        )


@router.get("/api/validation/report")
def get_validation_report(user: User):
    """Generate the owner-scoped field validation metrics, prototype status & laptop resource telemetry."""
    with connect(row_factory=dict_row) as conn:
        return build_validation_report(conn, user["id"])
