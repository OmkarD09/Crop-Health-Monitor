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
    footprint_geojson: dict[str, Any] | None = None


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
        raw_offset = float(band_meta.get("offset", 0.0))
        # Element84 Earth Search flags Sentinel-2 L2A COGs where the PB 04.00+ BOA offset was
        # already removed (`earthsearch:boa_offset_applied: true`) while still listing `offset: -0.1`
        # in `raster:bands`. Applying it twice crushes dark red reflectance to 0.0 (NDVI = 1.0).
        effective_offset = (
            0.0
            if band_name != "scl" and properties.get("earthsearch:boa_offset_applied") is True
            else raw_offset
        )
        return BandAsset(
            key=key,
            href=str(asset["href"]),
            scale=float(band_meta.get("scale", default_scale)),
            offset=effective_offset,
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


def _extract_footprint(feature: dict[str, Any]) -> dict[str, Any] | None:
    geom = feature.get("geometry")
    if (
        isinstance(geom, dict)
        and geom.get("type") in {"Polygon", "MultiPolygon"}
        and isinstance(geom.get("coordinates"), list)
        and geom["coordinates"]
    ):
        return {"type": geom["type"], "coordinates": geom["coordinates"]}
    bbox = feature.get("bbox")
    if isinstance(bbox, (list, tuple)) and len(bbox) >= 4:
        try:
            minx, miny = float(bbox[0]), float(bbox[1])
            maxx, maxy = float(bbox[2]), float(bbox[3])
        except (TypeError, ValueError):
            return None
        return {
            "type": "Polygon",
            "coordinates": [[[minx, miny], [maxx, miny], [maxx, maxy], [minx, maxy], [minx, miny]]],
        }
    return None


MAX_SEARCH_PAGES = 5
MAX_SEARCH_RESULTS = 100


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

    def _request_search(self, method: str, url: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        own_client = self._client is None
        client = self._client or httpx.Client(timeout=30.0)
        try:
            for attempt in range(self.max_retries + 1):
                try:
                    if method.upper() == "GET":
                        response = client.get(url)
                    else:
                        response = client.post(url, json=payload or {})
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

    def _post_search(self, payload: dict[str, Any]) -> dict[str, Any]:
        return self._request_search("POST", f"{self.stac_url}/search", payload)

    def _parse_feature(self, feature: dict[str, Any]) -> SceneCandidate | None:
        if not isinstance(feature, dict):
            return None
        scene_id = feature.get("id")
        if not scene_id:
            return None
        properties = feature.get("properties") or {}
        assets_raw = feature.get("assets") or {}
        acquired_at = _parse_datetime(properties.get("datetime"))

        resolved: dict[str, BandAsset] = {}
        for band_name in REQUIRED_BANDS:
            asset = _resolve_asset(band_name, assets_raw, properties)
            if asset is None:
                return None
            resolved[band_name] = asset
        for band_name in OPTIONAL_BANDS:
            asset = _resolve_asset(band_name, assets_raw, properties)
            if asset is not None:
                resolved[band_name] = asset

        cloud_raw = properties.get("eo:cloud_cover")
        cloud_cover = float(cloud_raw) if cloud_raw is not None else None
        crs = resolved["red"].crs or _extract_crs(properties, {})
        footprint = _extract_footprint(feature)

        return SceneCandidate(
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
            footprint_geojson=footprint,
        )

    def resolve_scene_by_id(
        self,
        scene_id: str,
        geometry: dict[str, Any] | None = None,
    ) -> SceneCandidate | None:
        """Resolve a single authoritative scene from the STAC catalog by its immutable scene ID."""
        payload: dict[str, Any] = {
            "collections": [self.product],
            "ids": [scene_id],
            "limit": 5,
        }
        data = self._post_search(payload)
        for feature in data.get("features") or []:
            candidate = self._parse_feature(feature)
            if candidate is not None and candidate.scene_id == scene_id:
                return candidate
        return None

    def search_scenes_with_meta(
        self,
        geometry: dict[str, Any],
        start_date: date,
        end_date: date,
        max_cloud_cover: float = 100.0,
        limit: int = 20,
        *,
        max_pages: int = MAX_SEARCH_PAGES,
        max_results: int = MAX_SEARCH_RESULTS,
    ) -> tuple[list[SceneCandidate], dict[str, Any]]:
        """Search scenes following STAC next pagination links within bounded page/result budgets."""
        payload: dict[str, Any] = {
            "collections": [self.product],
            "intersects": geometry,
            "datetime": f"{start_date.isoformat()}T00:00:00Z/{end_date.isoformat()}T23:59:59Z",
            "limit": min(limit, max_results),
        }
        if max_cloud_cover < 100.0:
            payload["query"] = {"eo:cloud_cover": {"lte": max_cloud_cover}}

        deduped: dict[str, tuple[SceneCandidate, str]] = {}
        seen_ids: set[str] = set()
        pages_fetched = 0
        truncated = False
        limit_reason: str | None = None

        next_method = "POST"
        next_url = f"{self.stac_url}/search"
        next_body: dict[str, Any] | None = payload

        while next_url and pages_fetched < max(1, max_pages):
            data = self._request_search(next_method, next_url, next_body)
            pages_fetched += 1
            for feature in data.get("features") or []:
                raw_id = feature.get("id") if isinstance(feature, dict) else None
                if not raw_id or raw_id in seen_ids:
                    continue
                seen_ids.add(str(raw_id))
                candidate = self._parse_feature(feature)
                if candidate is None:
                    if len(seen_ids) >= max_results:
                        truncated = True
                        limit_reason = "max_results"
                        break
                    continue

                properties = feature.get("properties") or {}
                key = _dedup_key(candidate.scene_id, properties, candidate.acquired_at)
                existing = deduped.get(key)
                if existing is None or candidate.scene_id > existing[0].scene_id:
                    deduped[key] = (candidate, key)

                if len(seen_ids) >= max_results:
                    truncated = True
                    limit_reason = "max_results"
                    break

            if truncated:
                break

            next_link = next(
                (lnk for lnk in (data.get("links") or []) if isinstance(lnk, dict) and lnk.get("rel") == "next" and lnk.get("href")),
                None,
            )
            if not next_link:
                next_url = ""
                break
            if pages_fetched >= max(1, max_pages):
                truncated = True
                limit_reason = "max_pages"
                break

            next_url = str(next_link["href"])
            link_method = str(next_link.get("method") or "GET").upper()
            if link_method == "POST":
                next_method = "POST"
                link_body = next_link.get("body") if isinstance(next_link.get("body"), dict) else {}
                if next_link.get("merge"):
                    next_body = {**payload, **link_body}
                else:
                    next_body = link_body or payload
            else:
                next_method = "GET"
                next_body = None

        items = sorted(
            (pair[0] for pair in deduped.values()),
            key=lambda s: (
                s.cloud_cover if s.cloud_cover is not None else 100.0,
                -s.acquired_at.timestamp(),
                s.scene_id,
            ),
        )
        return items, {
            "truncated": truncated,
            "limit_reason": limit_reason,
            "pages_fetched": pages_fetched,
            "total_seen": len(seen_ids),
        }

    def search_scenes(
        self,
        geometry: dict[str, Any],
        start_date: date,
        end_date: date,
        max_cloud_cover: float = 100.0,
        limit: int = 20,
    ) -> list[SceneCandidate]:
        items, _meta = self.search_scenes_with_meta(
            geometry=geometry,
            start_date=start_date,
            end_date=end_date,
            max_cloud_cover=max_cloud_cover,
            limit=limit,
        )
        return items
