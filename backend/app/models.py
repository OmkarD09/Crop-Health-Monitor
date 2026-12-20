"""Pydantic schemas for satellite analysis requests and responses."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator
from shapely.geometry import Polygon


class SelectedSceneRef(BaseModel):
    """Trusted identifier referencing a scene discovered from the catalog (no client asset URLs)."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    provider: Literal["earth-search"] = "earth-search"
    product: Literal["sentinel-2-l2a"] = "sentinel-2-l2a"
    scene_id: str = Field(min_length=3, max_length=128)


class SceneSearchRequest(BaseModel):
    """Search available Sentinel-2 scenes intersecting a saved farm boundary."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    season_id: UUID | None = None
    start_date: date
    end_date: date
    cloud_cover_max: int = Field(default=90, ge=0, le=100)
    limit: int = Field(default=20, ge=1, le=50)

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_date < self.start_date:
            raise ValueError("End date must be on or after the start date.")
        if (self.end_date - self.start_date).days > 366:
            raise ValueError("Choose a date window of at most 366 days.")
        return self


class ExploreSceneSearchRequest(BaseModel):
    """Stateless scene search for an unsaved temporary exploration polygon."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    geometry: dict[str, Any]
    start_date: date
    end_date: date
    cloud_cover_max: int = Field(default=90, ge=0, le=100)
    limit: int = Field(default=20, ge=1, le=50)

    @model_validator(mode="after")
    def validate_inputs(self):
        if self.end_date < self.start_date:
            raise ValueError("End date must be on or after the start date.")
        if (self.end_date - self.start_date).days > 366:
            raise ValueError("Choose a date window of at most 366 days.")
        coords = self.geometry.get("coordinates") if isinstance(self.geometry, dict) else None
        if self.geometry.get("type") != "Polygon" or not isinstance(coords, list) or len(coords) != 1:
            raise ValueError("Temporary exploration requires a valid GeoJSON Polygon.")
        ring = list(coords[0])
        if len(ring) < 3 or len(ring) > 1001:
            raise ValueError("Use between 3 and 1,000 corners for exploration.")
        for pt in ring:
            if not isinstance(pt, (list, tuple)) or len(pt) < 2:
                raise ValueError("Invalid coordinate pair in exploration polygon.")
            lon, lat = float(pt[0]), float(pt[1])
            if not (-180 <= lon <= 180 and -90 <= lat <= 90):
                raise ValueError("Exploration coordinates must be valid longitude and latitude.")
        poly = Polygon(ring)
        if not poly.is_valid or poly.area <= 0:
            raise ValueError("Temporary exploration edges must form a valid non-self-intersecting polygon.")
        return self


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
    include_hls_fallback: bool = False
    selected_scene: SelectedSceneRef | None = None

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


class ZonesRequest(BaseModel):
    """Request to compute or recompute Phase 5 inspection zones for an analysis."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    baseline_analysis_id: UUID | None = None
    exclude_sources: list[Literal["sentinel-2", "sentinel-1"]] = Field(default_factory=list)


class InspectionCreate(BaseModel):
    """Record a farmer field-walk finding independently of subsequent satellite measurements."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    analysis_id: UUID | None = None
    zone_id: UUID | None = None
    visited_at: datetime | None = None
    patch_label: str | None = Field(default=None, max_length=120)
    findings: str = Field(min_length=1, max_length=1000)
    condition_tag: Literal[
        "pest_or_disease",
        "water_stress",
        "waterlogging",
        "nutrient",
        "soil_or_weed",
        "normal_growth",
        "unknown",
    ] = "unknown"
    follow_up: str | None = Field(default=None, max_length=500)
    recovery_status: Literal[
        "pending_recheck",
        "improving",
        "stable",
        "worsening",
        "inconclusive",
    ] = "pending_recheck"


class InspectionUpdate(BaseModel):
    """Update recovery status or follow-up after subsequent measurements."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    follow_up: str | None = Field(default=None, max_length=500)
    recovery_status: Literal[
        "pending_recheck",
        "improving",
        "stable",
        "worsening",
        "inconclusive",
    ] | None = None


class AssistantRequest(BaseModel):
    """Request a plain-language grounded explanation in EN, MR or HI."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    language: Literal["en", "mr", "hi"] = "en"
    question: str | None = Field(default=None, max_length=300)
    compare_candidates: bool = True
