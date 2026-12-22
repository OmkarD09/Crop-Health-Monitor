"""Owner-scoped farm, season and boundary operations."""
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

from app.accounts import User
from app.database import connect

router = APIRouter(prefix="/api/farms", tags=["Farms"])


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Boundary(Input):
    type: Literal["Polygon"]
    coordinates: list[list[tuple[float, float]]] = Field(min_length=1, max_length=1)

    @model_validator(mode="after")
    def validate_outline(self):
        ring = list(self.coordinates[0])
        if len(ring) > 1001:
            raise ValueError("Use at most 1,000 corners.")
        if ring and ring[-1] == ring[0]:
            ring.pop()
        if len(ring) < 3 or len(set(ring)) != len(ring):
            raise ValueError("Mark at least three distinct corners without repeating a corner.")
        if any(not (-180 <= lon <= 180 and -90 <= lat <= 90) for lon, lat in ring):
            raise ValueError("Use longitude between -180 and 180 and latitude between -90 and 90.")
        if any(abs(ring[i][0]-ring[i-1][0]) >= 180 for i in range(len(ring))):
            raise ValueError("Boundaries crossing the date line are not supported.")
        polygon = Polygon(ring)
        if not polygon.is_valid or polygon.area <= 0:
            raise ValueError("Edges must not cross. Mark corners in order around the field.")
        self.coordinates = [list(orient(polygon, sign=1).exterior.coords)]
        return self


class Season(Input):
    crop: str = Field(min_length=1, max_length=80)
    sowing_date: date
    end_date: date | None = None

    @field_validator("crop")
    @classmethod
    def clean_crop(cls, value):
        if not value.strip():
            raise ValueError("Enter a crop.")
        return value.strip()

    @model_validator(mode="after")
    def dates(self):
        if self.end_date and self.end_date < self.sowing_date:
            raise ValueError("End date must be on or after the sowing date.")
        return self


class FarmCreate(Season):
    name: str = Field(min_length=1, max_length=100)
    boundary: Boundary

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError("Enter a farm name.")
        return value.strip()


class BoundaryUpdate(Input):
    boundary: Boundary
    expected_version: int = Field(ge=1)


class LandRecordUpdate(Input):
    district: str = Field(default="", max_length=100)
    taluka: str = Field(default="", max_length=100)
    village: str = Field(default="", max_length=100)
    gatSurveyNo: str = Field(default="", max_length=60)
    khata8aNo: str = Field(default="", max_length=60)
    ferfarNo: str = Field(default="", max_length=60)
    areaUnit: Literal["hectare_are", "guntha", "acre"] = "hectare_are"
    declaredPrimary: str = Field(default="", max_length=24)
    declaredAre: str = Field(default="", max_length=8)
    updatedAt: str = Field(default="", max_length=32)

    @field_validator("district", "taluka", "village", "gatSurveyNo", "khata8aNo", "ferfarNo",
                     "declaredPrimary", "declaredAre", "updatedAt")
    @classmethod
    def strip_text(cls, value):
        return value.strip()

    @field_validator("declaredPrimary", "declaredAre")
    @classmethod
    def non_negative_numeric_or_empty(cls, value):
        if not value:
            return ""
        try:
            num = float(value)
        except ValueError as exc:
            raise ValueError("Enter a valid non-negative number.") from exc
        if num < 0:
            raise ValueError("Value must be non-negative.")
        return value


def owned(conn, farm_id, user, lock=False):
    row = conn.execute("SELECT * FROM farms WHERE id=%s AND owner_id=%s" +
                       (" FOR UPDATE" if lock else ""), (farm_id, user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "Farm not found.")
    return row


FARM_SELECT = """
    SELECT f.id, f.name, f.active_boundary_version AS boundary_version,
           f.split_role, f.consent_recorded, f.consent_note, f.consented_at,
           f.land_record,
           b.area_m2, ST_AsGeoJSON(b.polygon,15)::json AS boundary
    FROM farms f JOIN boundaries b
      ON b.farm_id=f.id AND b.version=f.active_boundary_version
"""


def detail(conn, farm_id, user):
    row = conn.execute(FARM_SELECT + " WHERE f.id=%s AND f.owner_id=%s",
                       (farm_id, user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "Farm not found.")
    row["seasons"] = conn.execute("""
        SELECT id,crop,sowing_date,end_date FROM seasons
        WHERE farm_id=%s ORDER BY sowing_date DESC,created_at DESC,id
    """, (farm_id,)).fetchall()
    return row


def add_season(conn, farm_id, season):
    row = conn.execute("""
        INSERT INTO seasons (farm_id,crop,sowing_date,end_date) VALUES (%s,%s,%s,%s)
        ON CONFLICT (farm_id,crop,sowing_date) DO NOTHING
        RETURNING id,crop,sowing_date,end_date
    """, (farm_id, season.crop, season.sowing_date, season.end_date)).fetchone()
    if not row:
        raise HTTPException(409, "That crop and sowing date are already recorded.")
    return row


@router.post("/preview")
def preview(boundary: Boundary, user: User):
    with connect(row_factory=dict_row) as conn:
        row = conn.execute("""
            SELECT ST_Area(ST_SetSRID(ST_GeomFromGeoJSON(%s),4326)::geography) AS area_m2
        """, (boundary.model_dump_json(),)).fetchone()
    return {**row, "boundary": boundary}


@router.post("", status_code=201)
def create(data: FarmCreate, user: User):
    with connect(row_factory=dict_row) as conn:
        farm = conn.execute("INSERT INTO farms (owner_id,name) VALUES (%s,%s) RETURNING id",
                            (user["id"], data.name)).fetchone()
        conn.execute("""
            INSERT INTO boundaries (farm_id,version,polygon)
            VALUES (%s,1,ST_SetSRID(ST_GeomFromGeoJSON(%s),4326))
        """, (farm["id"], data.boundary.model_dump_json()))
        add_season(conn, farm["id"], data)
        return detail(conn, farm["id"], user)


@router.get("")
def list_farms(user: User, offset: int = Query(default=0, ge=0),
               limit: int = Query(default=50, ge=1, le=100)):
    with connect(row_factory=dict_row) as conn:
        total = conn.execute("SELECT count(*) AS n FROM farms WHERE owner_id=%s",
                             (user["id"],)).fetchone()["n"]
        rows = conn.execute(FARM_SELECT + """
            WHERE f.owner_id=%s ORDER BY lower(f.name),f.id LIMIT %s OFFSET %s
        """, (user["id"], limit, offset)).fetchall()
    return {"items": rows, "total": total}


@router.get("/{farm_id}")
def get_farm(farm_id: UUID, user: User):
    with connect(row_factory=dict_row) as conn:
        return detail(conn, farm_id, user)


@router.get("/{farm_id}/boundaries")
def boundaries(farm_id: UUID, user: User):
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return conn.execute("""
            SELECT version,area_m2,valid_from,ST_AsGeoJSON(polygon,15)::json AS boundary
            FROM boundaries WHERE farm_id=%s ORDER BY version DESC
        """, (farm_id,)).fetchall()


@router.put("/{farm_id}/boundary")
def change_boundary(farm_id: UUID, data: BoundaryUpdate, user: User):
    with connect(row_factory=dict_row) as conn:
        farm = owned(conn, farm_id, user, lock=True)
        if farm["active_boundary_version"] != data.expected_version:
            raise HTTPException(409, "The boundary changed in another window. Reopen this farm.")
        version = farm["active_boundary_version"] + 1
        conn.execute("""
            INSERT INTO boundaries (farm_id,version,polygon)
            VALUES (%s,%s,ST_SetSRID(ST_GeomFromGeoJSON(%s),4326))
        """, (farm_id, version, data.boundary.model_dump_json()))
        conn.execute("UPDATE farms SET active_boundary_version=%s WHERE id=%s", (version, farm_id))
        return detail(conn, farm_id, user)


@router.patch("/{farm_id}/land-record")
def update_land_record(farm_id: UUID, data: LandRecordUpdate, user: User):
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user, lock=True)
        payload = data.model_dump()
        if not payload["updatedAt"]:
            payload["updatedAt"] = date.today().isoformat()
        conn.execute(
            "UPDATE farms SET land_record=%s WHERE id=%s",
            (Jsonb(payload), farm_id),
        )
        return detail(conn, farm_id, user)


@router.get("/{farm_id}/seasons")
def list_seasons(farm_id: UUID, user: User):
    with connect(row_factory=dict_row) as conn:
        return detail(conn, farm_id, user)["seasons"]


@router.post("/{farm_id}/seasons", status_code=201)
def create_season(farm_id: UUID, data: Season, user: User):
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return add_season(conn, farm_id, data)


@router.get("/{farm_id}/seasons/{season_id}")
def get_season(farm_id: UUID, season_id: UUID, user: User):
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        row = conn.execute("""
            SELECT id,crop,sowing_date,end_date FROM seasons WHERE farm_id=%s AND id=%s
        """, (farm_id, season_id)).fetchone()
        if not row:
            raise HTTPException(404, "Season not found.")
        return row
