"""Sentinel-2 Level-2A scene discovery and metadata normalization (S01)."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timezone
import time
from typing import Any, Protocol

import httpx

from app.database import Settings

REQUIRED_BANDS: dict[str, tuple[str, ...]] = {
    "blue": ("blue", "B02"),
    "green": ("green", "B03"),
    "red": ("red", "B04"),
    "nir": ("nir", "B08"),
    "scl": ("scl", "SCL"),
}

OPTIONAL_BANDS: dict[str, tuple[str, ...]] = {
    "rededge1": ("rededge1", "B05"),
    "nir08": ("nir08", "B8A"),
    "swir16": ("swir16", "B11"),
}

ALL_BANDS: dict[str, tuple[str, ...]] = {**REQUIRED_BANDS, **OPTIONAL_BANDS}


class ProviderError(RuntimeError):
    """Raised when the satellite catalog or raster host fails."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class BandAsset:
    """Resolved raster asset with calibration and native grid metadata."""

    key: str
    href: str
    scale: float = 0.0001
    offset: float = 0.0
    nodata: float | int | None = 0
    gsd: float = 10.0
    crs: str | None = None


@dataclass(frozen=True)
class SceneCandidate:
    """Normalized Sentinel-2 Level-2A observation candidate."""

    provider: str
    product: str
    scene_id: str
    acquired_at: datetime
    native_resolution_m: float
    crs: str | None
    cloud_cover: float | None
    assets: dict[str, BandAsset]
    quality_meta: dict[str, Any] = field(default_factory=dict)


class SatelliteProvider(Protocol):
    name: str
    product: str

    def search_scenes(
        self,
        geometry: dict[str, Any],
        start_date: date,
        end_date: date,
        max_cloud_cover: float = 100.0,
        limit: int = 20,
    ) -> list[SceneCandidate]: ...


def _parse_datetime(raw: str | None) -> datetime:
    if not raw:
        raise ProviderError("provider_bad_response", "Satellite metadata omitted acquisition time.")
    normalized = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _extract_crs(properties: dict[str, Any], asset: dict[str, Any]) -> str | None:
    for source in (asset, properties):
        code = source.get("proj:code")
        if isinstance(code, str) and code:
            return code
        epsg = source.get("proj:epsg")
        if isinstance(epsg, int):
            return f"EPSG:{epsg}"
    return None


def _resolve_asset(
    band_name: str,
    assets: dict[str, Any],
    properties: dict[str, Any],
) -> BandAsset | None:
    for key in ALL_BANDS[band_name]:
        asset = assets.get(key)
        if not isinstance(asset, dict) or not asset.get("href"):
            continue
        raster_bands = asset.get("raster:bands") or []
        band_meta = raster_bands[0] if isinstance(raster_bands, list) and raster_bands else {}
        default_gsd = 20.0 if band_name in {"scl", "rededge1", "nir08", "swir16"} else 10.0
        default_scale = 1.0 if band_name == "scl" else 0.0001
        return BandAsset(
            key=key,
            href=str(asset["href"]),
            scale=float(band_meta.get("scale", default_scale)),
            offset=float(band_meta.get("offset", 0.0)),
            nodata=band_meta.get("nodata", 0),
            gsd=float(asset.get("gsd") or band_meta.get("spatial_resolution") or default_gsd),
            crs=_extract_crs(properties, asset),
        )
    return None


def _dedup_key(scene_id: str, properties: dict[str, Any], acquired_at: datetime) -> str:
    grid_code = properties.get("grid:code")
    if grid_code:
        return f"{grid_code}:{acquired_at.strftime('%Y-%m-%dT%H:%M')}"
    parts = scene_id.split("_")
    if len(parts) >= 3:
        return f"{parts[0]}_{parts[1]}_{parts[2]}"
    return scene_id


class EarthSearchProvider:
    """Free Sentinel-2 Level-2A catalog via Element84 Earth Search STAC API."""

    name = "earth-search"
    product = "sentinel-2-l2a"

    def __init__(
        self,
        stac_url: str | None = None,
        client: httpx.Client | None = None,
        max_retries: int = 2,
    ) -> None:
        self.stac_url = (stac_url or Settings().earth_search_stac_url).rstrip("/")
        self._client = client
        self.max_retries = max_retries

    def _post_search(self, payload: dict[str, Any]) -> dict[str, Any]:
        url = f"{self.stac_url}/search"
        own_client = self._client is None
        client = self._client or httpx.Client(timeout=30.0)
        try:
            for attempt in range(self.max_retries + 1):
                try:
                    response = client.post(url, json=payload)
                except httpx.TimeoutException as exc:
                    if attempt < self.max_retries:
                        time.sleep(0.5 * (attempt + 1))
                        continue
                    raise ProviderError(
                        "provider_timeout",
                        "Satellite catalog timed out. Please try again shortly.",
                    ) from exc
                except httpx.HTTPError as exc:
                    if attempt < self.max_retries:
                        time.sleep(0.5 * (attempt + 1))
                        continue
                    raise ProviderError(
                        "provider_unavailable",
                        "Satellite catalog could not be reached. Please try again later.",
                    ) from exc

                if response.status_code in {429, 502, 503, 504} and attempt < self.max_retries:
                    retry_after = response.headers.get("Retry-After", "")
                    delay = min(float(retry_after), 5.0) if retry_after.isdigit() else 0.5 * (attempt + 1)
                    time.sleep(delay)
                    continue

                if response.status_code >= 400:
                    raise ProviderError(
                        "provider_unavailable",
                        "Satellite catalog returned an error. Please try again later.",
                    )

                try:
                    data = response.json()
                except ValueError as exc:
                    raise ProviderError(
                        "provider_bad_response",
                        "Satellite catalog returned an unreadable response.",
                    ) from exc

                if not isinstance(data, dict) or not isinstance(data.get("features"), list):
                    raise ProviderError(
                        "provider_bad_response",
                        "Satellite catalog returned an unexpected payload.",
                    )
                return data
            raise ProviderError("provider_unavailable", "Satellite catalog is temporarily unavailable.")
        finally:
            if own_client:
                client.close()

    def search_scenes(
        self,
        geometry: dict[str, Any],
        start_date: date,
        end_date: date,
        max_cloud_cover: float = 100.0,
        limit: int = 20,
    ) -> list[SceneCandidate]:
        payload: dict[str, Any] = {
            "collections": [self.product],
            "intersects": geometry,
            "datetime": f"{start_date.isoformat()}T00:00:00Z/{end_date.isoformat()}T23:59:59Z",
            "limit": limit,
        }
        if max_cloud_cover < 100.0:
            payload["query"] = {"eo:cloud_cover": {"lte": max_cloud_cover}}

        data = self._post_search(payload)
        deduped: dict[str, SceneCandidate] = {}
        seen_ids: set[str] = set()

        for feature in data["features"]:
            if not isinstance(feature, dict):
                continue
            scene_id = feature.get("id")
            if not scene_id or scene_id in seen_ids:
                continue
            seen_ids.add(scene_id)

            properties = feature.get("properties") or {}
            assets_raw = feature.get("assets") or {}
            acquired_at = _parse_datetime(properties.get("datetime"))

            resolved: dict[str, BandAsset] = {}
            missing = False
            for band_name in REQUIRED_BANDS:
                asset = _resolve_asset(band_name, assets_raw, properties)
                if asset is None:
                    missing = True
                    break
                resolved[band_name] = asset
            if missing:
                continue
            for band_name in OPTIONAL_BANDS:
                asset = _resolve_asset(band_name, assets_raw, properties)
                if asset is not None:
                    resolved[band_name] = asset

            cloud_raw = properties.get("eo:cloud_cover")
            cloud_cover = float(cloud_raw) if cloud_raw is not None else None
            crs = resolved["red"].crs or _extract_crs(properties, {})

            candidate = SceneCandidate(
                provider=self.name,
                product=self.product,
                scene_id=str(scene_id),
                acquired_at=acquired_at,
                native_resolution_m=resolved["red"].gsd,
                crs=crs,
                cloud_cover=cloud_cover,
                assets=resolved,
                quality_meta={
                    "collection": self.product,
                    "cloud_cover_scene_pct": cloud_cover,
                    "crs": crs,
                    "bands": {
                        name: {
                            "key": b.key,
                            "scale": b.scale,
                            "offset": b.offset,
                            "nodata": b.nodata,
                            "gsd": b.gsd,
                        }
                        for name, b in resolved.items()
                    },
                },
            )

            key = _dedup_key(candidate.scene_id, properties, acquired_at)
            existing = deduped.get(key)
            if existing is None or candidate.scene_id > existing.scene_id:
                deduped[key] = candidate

        # Evaluate clearest scenes first, breaking ties by newest acquisition time.
        return sorted(
            deduped.values(),
            key=lambda s: (
                s.cloud_cover if s.cloud_cover is not None else 100.0,
                -s.acquired_at.timestamp(),
                s.scene_id,
            ),
        )
