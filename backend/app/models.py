"""Pydantic schemas for satellite analysis requests and responses."""
from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class AnalysisCreate(BaseModel):
    """Request to queue a Sentinel-2 analysis for an owned farm."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    season_id: UUID | None = None
    start_date: date
    end_date: date
    cloud_cover_max: int = Field(default=90, ge=0, le=100)
    include_sources: list[Literal["sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap"]] = Field(
        default_factory=lambda: ["sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap"]
    )

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_date < self.start_date:
            raise ValueError("End date must be on or after the start date.")
        if (self.end_date - self.start_date).days > 366:
            raise ValueError("Choose a date window of at most 366 days.")
        return self


AnalysisState = Literal["queued", "running", "ready", "partial", "no_data", "failed"]


class AnalysisSource(BaseModel):
    provider: str
    product: str
    scene_id: str | None = None
    observed_at: datetime | None = None
    native_resolution_m: float | None = None
    crs: str | None = None
    cloud_cover: float | None = None
    reason: str | None = None


class AnalysisResponse(BaseModel):
    id: UUID
    farm_id: UUID
    boundary_version: int
    season_id: UUID | None = None
    start_date: date
    end_date: date
    state: AnalysisState
    algorithm_version: str
    coverage_fraction: float = Field(ge=0.0, le=1.0)
    valid_area_m2: float = Field(ge=0.0)
    unknown_area_m2: float = Field(ge=0.0)
    field_area_m2: float = Field(ge=0.0)
    ndvi_stats: dict[str, float | None] | None = None
    sources: list[AnalysisSource] = Field(default_factory=list)
    exclusions: dict[str, int] | None = None
    layers: dict[str, object] | None = None
    advisory: str | None = None
    error: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None
