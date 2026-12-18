"""Eligibility, archive coverage and pixel-adequacy adapters for Resourcesat-2A LISS-IV (D03) and EnMAP (D04)."""
from __future__ import annotations

from datetime import date
from typing import Any

import httpx
import numpy as np
from pyproj import Transformer
from rasterio.transform import from_origin
import shapely
from shapely.geometry import shape

from app.database import Settings
from app.geospatial import compute_pixel_overlap

MIN_ENMAP_UNMIXED_PIXELS = 12


def assess_enmap_unmixed_pixels(
    boundary_geojson: dict[str, Any],
    pixel_size_m: float = 30.0,
) -> dict[str, Any]:
    """Count fully contained (unmixed) 30 m pixels inside the saved field boundary."""
    farm_wgs84 = shape(boundary_geojson)
    centroid = farm_wgs84.centroid
    utm_zone = int((centroid.x + 180.0) / 6.0) + 1
    epsg = 32600 + utm_zone if centroid.y >= 0 else 32700 + utm_zone

    to_utm = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)
    farm_proj = shapely.transform(
        farm_wgs84, lambda xy: np.column_stack(to_utm.transform(xy[:, 0], xy[:, 1]))
    )
    minx, miny, maxx, maxy = farm_proj.bounds
    origin_x = float(np.floor(minx / pixel_size_m) * pixel_size_m)
    origin_y = float(np.ceil(maxy / pixel_size_m) * pixel_size_m)
    width = max(1, int(np.ceil((maxx - origin_x) / pixel_size_m)))
    height = max(1, int(np.ceil((origin_y - miny) / pixel_size_m)))

    overlap = compute_pixel_overlap(farm_proj, from_origin(origin_x, origin_y, pixel_size_m, pixel_size_m), width, height)
    pure_pixels = int(np.sum(overlap >= 0.99))
    touching_pixels = int(np.sum(overlap > 0.0))

    return {
        "pixel_size_m": pixel_size_m,
        "pure_unmixed_pixels": pure_pixels,
        "touching_pixels": touching_pixels,
        "min_required_pixels": MIN_ENMAP_UNMIXED_PIXELS,
        "adequate": pure_pixels >= MIN_ENMAP_UNMIXED_PIXELS,
        "field_area_m2": round(float(farm_proj.area), 2),
    }


def evaluate_resourcesat_liss4(
    boundary_geojson: dict[str, Any],
    start_date: date,
    end_date: date,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Evaluate free Resourcesat-2A LISS-IV (~5.8 m) eligibility and coverage on ISRO Bhoonidhi (D03)."""
    settings = Settings()
    if not settings.bhoonidhi_user_id or not settings.bhoonidhi_password:
        return {
            "source": "resourcesat-2a-liss4",
            "status": "blocked",
            "resolution_m": 5.8,
            "reason": "registration_required",
            "terms_checked": True,
            "note": (
                "Resourcesat-2A LISS-IV (5.8 m) open-access download via ISRO Bhoonidhi requires "
                "registered account credentials (BHOONIDHI_USER_ID / BHOONIDHI_PASSWORD). "
                "Paid products are excluded under the ₹0 spend constraint."
            ),
        }

    # Authenticated Bhoonidhi check when credentials are supplied.
    own = client is None
    http = client or httpx.Client(timeout=20.0)
    try:
        auth_resp = http.post(
            "https://bhoonidhi.nrsc.gov.in/bhoonidhi/auth/token",
            json={
                "userId": settings.bhoonidhi_user_id,
                "password": settings.bhoonidhi_password.get_secret_value(),
            },
        )
        if auth_resp.status_code in {401, 403}:
            return {
                "source": "resourcesat-2a-liss4",
                "status": "blocked",
                "resolution_m": 5.8,
                "reason": "credentials_rejected",
                "note": "Bhoonidhi rejected the configured account credentials or account lacks LISS-IV access.",
            }
        auth_resp.raise_for_status()
        token = auth_resp.json().get("token") or auth_resp.json().get("access_token")
        if not token:
            return {
                "source": "resourcesat-2a-liss4",
                "status": "blocked",
                "resolution_m": 5.8,
                "reason": "unsupported_auth_response",
                "note": "Bhoonidhi authentication did not return a session token.",
            }

        bounds = shape(boundary_geojson).bounds  # (minx, miny, maxx, maxy)
        search_resp = http.post(
            "https://bhoonidhi.nrsc.gov.in/bhoonidhi/data",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "bbox": list(bounds),
                "datetime": f"{start_date.isoformat()}/{end_date.isoformat()}",
                "satellite": "Resourcesat-2A",
                "sensor": "LISS-IV",
            },
        )
        if search_resp.status_code >= 400:
            return {
                "source": "resourcesat-2a-liss4",
                "status": "blocked",
                "resolution_m": 5.8,
                "reason": f"bhoonidhi_http_{search_resp.status_code}",
                "note": "Bhoonidhi data endpoint returned an unsupported or blocked response.",
            }
        items = search_resp.json().get("features") or search_resp.json().get("results") or []
        if not items:
            return {
                "source": "resourcesat-2a-liss4",
                "status": "no_data",
                "resolution_m": 5.8,
                "reason": "no_scenes_in_window",
                "note": "No free Resourcesat-2A LISS-IV passes covered this field in the date window.",
            }
        return {
            "source": "resourcesat-2a-liss4",
            "status": "blocked",
            "resolution_m": 5.8,
            "reason": "order_fulfilment_external",
            "scene_count": len(items),
            "note": (
                f"Found {len(items)} Bhoonidhi LISS-IV product(s), but direct COG window streaming "
                "is unavailable without manual/async archive order fulfilment."
            ),
        }
    except httpx.HTTPError:
        return {
            "source": "resourcesat-2a-liss4",
            "status": "failed",
            "resolution_m": 5.8,
            "reason": "bhoonidhi_unreachable",
            "note": "Could not reach ISRO Bhoonidhi catalog.",
        }
    finally:
        if own:
            http.close()


def evaluate_enmap(
    boundary_geojson: dict[str, Any],
    start_date: date,
    end_date: date,
    stac_url: str | None = None,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Check EnMAP 30 m archive coverage and whether enough unmixed interior pixels exist (D04)."""
    settings = Settings()
    base_url = (stac_url or settings.enmap_stac_url).rstrip("/")
    adequacy = assess_enmap_unmixed_pixels(boundary_geojson, pixel_size_m=30.0)

    own = client is None
    http = client or httpx.Client(timeout=20.0)
    try:
        resp = http.post(
            f"{base_url}/search",
            json={
                "collections": ["ENMAP_HSI_L2A"],
                "intersects": boundary_geojson,
                "datetime": f"{start_date.isoformat()}T00:00:00Z/{end_date.isoformat()}T23:59:59Z",
                "limit": 10,
            },
        )
        if resp.status_code >= 400:
            return {
                "source": "enmap",
                "status": "failed",
                "resolution_m": 30.0,
                "reason": "enmap_catalog_error",
                "adequacy": adequacy,
                "note": "EnMAP STAC catalog returned an error.",
            }
        features = resp.json().get("features") or []
    except httpx.HTTPError:
        return {
            "source": "enmap",
            "status": "failed",
            "resolution_m": 30.0,
            "reason": "enmap_unreachable",
            "adequacy": adequacy,
            "note": "Could not reach DLR EnMAP archive catalog.",
        }
    finally:
        if own:
            http.close()

    scenes = [
        {
            "scene_id": f.get("id"),
            "observed_at": (f.get("properties") or {}).get("datetime"),
            "cloud_cover": (f.get("properties") or {}).get("eo:cloud_cover"),
            "overall_quality": (f.get("properties") or {}).get("enmap:overallQuality"),
            "vnir_missing_bands": (f.get("properties") or {}).get("enmap:vnirNumberChannelsMissing"),
            "swir_missing_bands": (f.get("properties") or {}).get("enmap:swirNumberChannelsMissing"),
        }
        for f in features
        if isinstance(f, dict) and f.get("id")
    ]

    if not scenes:
        return {
            "source": "enmap",
            "status": "no_data",
            "resolution_m": 30.0,
            "reason": "no_archive_scenes",
            "adequacy": adequacy,
            "scenes": [],
            "note": (
                f"No EnMAP L2A scenes intersect this field between {start_date} and {end_date}. "
                f"Unmixed 30 m pixel check: {adequacy['pure_unmixed_pixels']} pure pixel(s) "
                f"(minimum {MIN_ENMAP_UNMIXED_PIXELS} required)."
            ),
        }

    if not adequacy["adequate"]:
        return {
            "source": "enmap",
            "status": "insufficient_pixels",
            "resolution_m": 30.0,
            "reason": "field_too_small_for_30m",
            "adequacy": adequacy,
            "scenes": scenes[:3],
            "note": (
                f"Found {len(scenes)} EnMAP 30 m scene(s), but this field contains only "
                f"{adequacy['pure_unmixed_pixels']} unmixed interior 30 m pixel(s) "
                f"(minimum {MIN_ENMAP_UNMIXED_PIXELS} required to avoid neighbouring-crop mixing)."
            ),
        }

    if not settings.dlr_eoc_username or not settings.dlr_eoc_password:
        return {
            "source": "enmap",
            "status": "blocked",
            "resolution_m": 30.0,
            "reason": "dlr_eoc_credentials_required",
            "adequacy": adequacy,
            "scenes": scenes[:3],
            "note": (
                f"Found {len(scenes)} EnMAP L2A scene(s) with {adequacy['pure_unmixed_pixels']} unmixed 30 m pixels, "
                "but COG download requires registered DLR EOC credentials (DLR_EOC_USERNAME / DLR_EOC_PASSWORD)."
            ),
        }

    return {
        "source": "enmap",
        "status": "blocked",
        "resolution_m": 30.0,
        "reason": "hyperspectral_download_deferred",
        "adequacy": adequacy,
        "scenes": scenes[:3],
        "note": (
            f"EnMAP archive found {len(scenes)} scene(s) and {adequacy['pure_unmixed_pixels']} unmixed 30 m pixels; "
            "authenticated 224-band cube download is staged for Phase 5+ evaluation."
        ),
    }
