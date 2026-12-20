"""Attributed Open-Meteo weather observations, forecasts and offline fallback (W01)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import time
from typing import Any
from uuid import UUID

import httpx
from psycopg.types.json import Jsonb
from shapely.geometry import shape

from app.database import Settings

WEATHER_CACHE_TTL = timedelta(minutes=60)


def _rounded_centroid(polygon_geojson: dict[str, Any]) -> tuple[float, float]:
    centroid = shape(polygon_geojson).centroid
    # Round to 2 decimal places (~1.1 km) to avoid leaking exact parcel coordinates externally.
    return round(float(centroid.y), 2), round(float(centroid.x), 2)


def fetch_open_meteo(
    lat: float,
    lon: float,
    *,
    base_url: str | None = None,
    client: httpx.Client | None = None,
    max_retries: int = 1,
) -> dict[str, Any]:
    """Fetch 7 days of recent observations + 5 days forecast from Open-Meteo with bounded retries."""
    url = base_url or Settings().open_meteo_url
    params = {
        "latitude": lat,
        "longitude": lon,
        "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration",
        "timezone": "UTC",
        "past_days": 7,
        "forecast_days": 5,
    }
    own = client is None
    http = client or httpx.Client(timeout=10.0)
    try:
        for attempt in range(max_retries + 1):
            try:
                resp = http.get(url, params=params)
            except httpx.HTTPError as exc:
                if attempt < max_retries:
                    time.sleep(0.3 * (attempt + 1))
                    continue
                raise RuntimeError("Weather provider is currently unreachable.") from exc

            if resp.status_code in {429, 502, 503, 504} and attempt < max_retries:
                time.sleep(0.4 * (attempt + 1))
                continue
            if resp.status_code >= 400:
                raise RuntimeError(f"Weather provider returned HTTP {resp.status_code}.")

            payload = resp.json()
            daily_raw = payload.get("daily") or {}
            times = daily_raw.get("time") or []
            if not times:
                raise RuntimeError("Weather provider returned no daily entries.")

            today_str = datetime.now(timezone.utc).date().isoformat()
            tmax = daily_raw.get("temperature_2m_max") or []
            tmin = daily_raw.get("temperature_2m_min") or []
            precip = daily_raw.get("precipitation_sum") or []
            et0 = daily_raw.get("et0_fao_evapotranspiration") or []

            days = []
            for idx, day_str in enumerate(times):
                days.append(
                    {
                        "date": day_str,
                        "kind": "forecast" if day_str > today_str else "observation",
                        "temp_max_c": tmax[idx] if idx < len(tmax) else None,
                        "temp_min_c": tmin[idx] if idx < len(tmin) else None,
                        "precip_mm": precip[idx] if idx < len(precip) else None,
                        "et0_mm": et0[idx] if idx < len(et0) else None,
                    }
                )

            return {
                "provider": "open-meteo",
                "attribution": "Open-Meteo weather observations & forecast",
                "grid_lat": float(payload.get("latitude", lat)),
                "grid_lon": float(payload.get("longitude", lon)),
                "location_precision_km": 11.0,
                "units": payload.get("daily_units")
                or {
                    "temperature_2m_max": "°C",
                    "temperature_2m_min": "°C",
                    "precipitation_sum": "mm",
                    "et0_fao_evapotranspiration": "mm",
                },
                "daily": days,
            }
        raise RuntimeError("Weather provider failed after retries.")
    finally:
        if own:
            http.close()


def get_farm_weather(
    conn,
    farm_id: UUID,
    *,
    force_refresh: bool = False,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Return cached or freshly fetched attributed weather, degrading gracefully when offline."""
    latest_cached = conn.execute(
        """
        SELECT id, provider, grid_lat, grid_lon, location_precision_km,
               fetched_at, daily, units, status, error_message
        FROM weather_snapshots
        WHERE farm_id = %s AND status = 'available'
        ORDER BY fetched_at DESC
        LIMIT 1
        """,
        (farm_id,),
    ).fetchone()

    now = datetime.now(timezone.utc)
    if (
        not force_refresh
        and latest_cached is not None
        and (now - latest_cached["fetched_at"]) < WEATHER_CACHE_TTL
    ):
        return {
            "farm_id": str(farm_id),
            "status": "available",
            "cached": True,
            "stale": False,
            "provider": latest_cached["provider"],
            "attribution": "Open-Meteo weather observations & forecast",
            "grid_lat": latest_cached["grid_lat"],
            "grid_lon": latest_cached["grid_lon"],
            "location_precision_km": latest_cached["location_precision_km"],
            "fetched_at": latest_cached["fetched_at"].isoformat(),
            "units": latest_cached["units"],
            "daily": latest_cached["daily"],
            "error": None,
        }

    boundary = conn.execute(
        """
        SELECT ST_AsGeoJSON(b.polygon, 15)::json AS polygon
        FROM farms f
        JOIN boundaries b ON b.farm_id = f.id AND b.version = f.active_boundary_version
        WHERE f.id = %s
        """,
        (farm_id,),
    ).fetchone()
    if not boundary:
        raise ValueError("Farm boundary not found.")

    lat, lon = _rounded_centroid(boundary["polygon"])
    try:
        fresh = fetch_open_meteo(lat, lon, client=client)
        inserted = conn.execute(
            """
            INSERT INTO weather_snapshots (
                farm_id, provider, grid_lat, grid_lon, location_precision_km,
                fetched_at, daily, units, status
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'available')
            RETURNING fetched_at
            """,
            (
                farm_id,
                fresh["provider"],
                fresh["grid_lat"],
                fresh["grid_lon"],
                fresh["location_precision_km"],
                datetime.now(timezone.utc),
                Jsonb(fresh["daily"]),
                Jsonb(fresh["units"]),
            ),
        ).fetchone()
        return {
            "farm_id": str(farm_id),
            "status": "available",
            "cached": False,
            "stale": False,
            "provider": fresh["provider"],
            "attribution": fresh["attribution"],
            "grid_lat": fresh["grid_lat"],
            "grid_lon": fresh["grid_lon"],
            "location_precision_km": fresh["location_precision_km"],
            "fetched_at": inserted["fetched_at"].isoformat(),
            "units": fresh["units"],
            "daily": fresh["daily"],
            "error": None,
        }
    except Exception as exc:
        msg = str(exc) or "Weather provider unavailable."
        conn.execute(
            """
            INSERT INTO weather_snapshots (
                farm_id, provider, grid_lat, grid_lon, location_precision_km,
                daily, units, status, error_message
            )
            VALUES (%s, 'open-meteo', %s, %s, 11.0, '[]'::jsonb, '{}'::jsonb, 'unavailable', %s)
            """,
            (farm_id, lat, lon, msg),
        )
        if latest_cached is not None:
            return {
                "farm_id": str(farm_id),
                "status": "unavailable",
                "cached": True,
                "stale": True,
                "provider": latest_cached["provider"],
                "attribution": "Open-Meteo (cached prior snapshot; live refresh failed)",
                "grid_lat": latest_cached["grid_lat"],
                "grid_lon": latest_cached["grid_lon"],
                "location_precision_km": latest_cached["location_precision_km"],
                "fetched_at": latest_cached["fetched_at"].isoformat(),
                "units": latest_cached["units"],
                "daily": latest_cached["daily"],
                "error": f"Live weather refresh unavailable ({msg}). Showing cached snapshot; field map remains usable.",
            }
        return {
            "farm_id": str(farm_id),
            "status": "unavailable",
            "cached": False,
            "stale": False,
            "provider": "open-meteo",
            "attribution": "Open-Meteo",
            "grid_lat": lat,
            "grid_lon": lon,
            "location_precision_km": 11.0,
            "fetched_at": now.isoformat(),
            "units": {},
            "daily": [],
            "error": f"Weather data unavailable ({msg}). Satellite map and field tools remain usable.",
        }
