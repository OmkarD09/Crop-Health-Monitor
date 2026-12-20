"""Eligibility, archive coverage and pixel-adequacy adapters for Resourcesat-2A LISS-IV (D03) and EnMAP (D04)."""
from __future__ import annotations

from datetime import date
from pathlib import Path
import re
import tempfile
from typing import Any
import xml.etree.ElementTree as ET

import httpx
import numpy as np
from pyproj import Transformer
import rasterio
from rasterio.transform import from_origin
import shapely
from shapely.geometry import shape

from app.database import Settings
from app.geospatial import (
    STATUS_INVALID,
    STATUS_OUTSIDE,
    STATUS_VALID,
    compute_ndvi,
    compute_pixel_overlap,
)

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


def parse_wavelengths_from_descriptions(descriptions: tuple[str | None, ...] | None) -> list[float] | None:
    """Extract band center wavelengths in nanometres from raster band descriptions when present."""
    if not descriptions:
        return None
    out: list[float] = []
    for desc in descriptions:
        if not desc:
            return None
        m_um = re.search(r"(\d+(?:\.\d+)?)\s*(?:um|µm|micrometer)", desc, flags=re.IGNORECASE)
        if m_um:
            out.append(float(m_um.group(1)) * 1000.0)
            continue
        m_nm = re.search(r"(\d{3,4}(?:\.\d+)?)\s*nm", desc, flags=re.IGNORECASE)
        if m_nm:
            out.append(float(m_nm.group(1)))
            continue
        return None
    return out if len(out) == len(descriptions) else None


def parse_enmap_metadata_xml(xml_text: str) -> list[float] | None:
    """Parse EnMAP METADATA.XML band center wavelengths (in nanometres)."""
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return None
    vals: list[float] = []
    for elem in root.iter():
        tag = elem.tag.split("}")[-1].lower()
        if tag in {"wavelengthcenterofband", "wavelength"} and elem.text:
            try:
                v = float(elem.text.strip())
                vals.append(v * 1000.0 if 0.2 <= v <= 10.0 else v)
            except ValueError:
                continue
    return vals if len(vals) >= 10 else None


def select_spectral_band_indices(
    band_count: int,
    wavelengths_nm: list[float] | None = None,
) -> tuple[int, int, int | None, str]:
    """Select 1-based (red, nir, optional red_edge, mode) matching wavelengths or safe defaults."""
    if wavelengths_nm and len(wavelengths_nm) == band_count and band_count >= 2:
        arr = np.asarray(wavelengths_nm, dtype=np.float64)
        red_idx = int(np.argmin(np.abs(arr - 665.0))) + 1
        nir_candidates = np.where((arr >= 760.0) & (arr <= 920.0))[0]
        if nir_candidates.size > 0:
            best_rel = int(np.argmin(np.abs(arr[nir_candidates] - 860.0)))
            nir_idx = int(nir_candidates[best_rel]) + 1
        else:
            nir_idx = int(np.argmin(np.abs(arr - 860.0))) + 1
        re_candidates = np.where((arr >= 690.0) & (arr <= 740.0))[0]
        re_idx = int(re_candidates[int(np.argmin(np.abs(arr[re_candidates] - 705.0)))]) + 1 if re_candidates.size else None
        if red_idx == nir_idx and band_count >= 2:
            nir_idx = 2 if red_idx != 2 else 1
        return red_idx, nir_idx, re_idx, "wavelength_matched"
    if band_count >= 100:
        # Uncalibrated full EnMAP VNIR+SWIR cube without wavelength sidecar (~660 nm & ~860 nm VNIR positions).
        return 45, 73, 52, "estimated_enmap_index"
    return 1, 2, None, "positional_default"


def _clip_authorized_spectral_raster(
    *,
    href: str,
    boundary_geojson: dict[str, Any],
    red_band_index: int | None = None,
    nir_band_index: int | None = None,
    wavelengths_nm: list[float] | None = None,
    auth: tuple[str, str] | None = None,
    headers: dict[str, str] | None = None,
    scale: float = 0.0001,
    offset: float = 0.0,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Download an authorized remote raster via Basic/Bearer auth and clip it inside the field."""
    own = client is None
    http = client or httpx.Client(timeout=45.0, follow_redirects=True)
    tmp_path: Path | None = None
    try:
        resp = http.get(href, auth=auth, headers=headers)
        if resp.status_code in {401, 403}:
            return {"status": "blocked", "reason": "credentials_rejected"}
        if resp.status_code >= 400:
            return {"status": "failed", "reason": f"download_http_{resp.status_code}"}
        with tempfile.NamedTemporaryFile(suffix=".tif", delete=False) as tf:
            tf.write(resp.content)
            tmp_path = Path(tf.name)
    except httpx.HTTPError:
        return {"status": "failed", "reason": "asset_download_unreachable"}
    finally:
        if own:
            http.close()

    try:
        with rasterio.open(tmp_path) as src:
            if red_band_index is not None and nir_band_index is not None:
                red_idx, nir_idx, band_mode = red_band_index, nir_band_index, "explicit_index"
            else:
                wl = wavelengths_nm or parse_wavelengths_from_descriptions(src.descriptions)
                red_idx, nir_idx, _, band_mode = select_spectral_band_indices(src.count, wl)
            if src.count < max(red_idx, nir_idx):
                return {"status": "failed", "reason": "insufficient_spectral_bands"}
            farm_wgs84 = shape(boundary_geojson)
            src_crs = src.crs
            to_src = Transformer.from_crs("EPSG:4326", src_crs, always_xy=True) if src_crs else None
            farm_proj = (
                shapely.transform(farm_wgs84, lambda xy: np.column_stack(to_src.transform(xy[:, 0], xy[:, 1])))
                if to_src
                else farm_wgs84
            )
            minx, miny, maxx, maxy = farm_proj.bounds
            win = rasterio.windows.from_bounds(minx, miny, maxx, maxy, transform=src.transform)
            col_off = max(0, int(np.floor(win.col_off)))
            row_off = max(0, int(np.floor(win.row_off)))
            max_w = min(src.width - col_off, int(np.ceil(win.col_off + win.width)) - col_off)
            max_h = min(src.height - row_off, int(np.ceil(win.row_off + win.height)) - row_off)
            if max_w <= 0 or max_h <= 0:
                return {"status": "no_data", "reason": "outside_raster_footprint"}
            cw = rasterio.windows.Window(col_off, row_off, max_w, max_h)
            c_tf = src.window_transform(cw)
            red_raw = src.read(red_idx, window=cw).astype(np.float64)
            nir_raw = src.read(nir_idx, window=cw).astype(np.float64)
            nodata = src.nodata
            scales = src.scales or (scale,)
            offsets = src.offsets or (offset,)
            app_scale = float(scales[0]) if float(scales[0]) != 1.0 else scale
            app_offset = float(offsets[0]) if float(offsets[0]) != 0.0 else offset

            overlap = compute_pixel_overlap(farm_proj, c_tf, max_w, max_h)
            inside = overlap > 0.0
            invalid = ~np.isfinite(red_raw) | ~np.isfinite(nir_raw)
            if nodata is not None and np.isfinite(float(nodata)):
                invalid = invalid | (red_raw == float(nodata)) | (nir_raw == float(nodata))
            red = np.clip(red_raw * app_scale + app_offset, 0.0, None)
            nir = np.clip(nir_raw * app_scale + app_offset, 0.0, None)

            status = np.full((max_h, max_w), STATUS_OUTSIDE, dtype=np.int32)
            status[inside] = STATUS_VALID
            status[inside & invalid] = STATUS_INVALID
            ndvi = compute_ndvi(nir, red, valid_mask=(status == STATUS_VALID))
            usable = np.isfinite(ndvi) & inside
            if not np.any(usable):
                return {"status": "no_data", "reason": "no_valid_pixels"}
            vals = ndvi[usable]
            return {
                "status": "ready",
                "valid_pixels": int(np.sum(usable)),
                "resolution_m": round(float(abs(c_tf.a)), 2),
                "median_ndvi": round(float(np.median(vals)), 4),
                "min_ndvi": round(float(np.min(vals)), 4),
                "max_ndvi": round(float(np.max(vals)), 4),
                "band_mapping_mode": band_mode,
                "red_band_index": red_idx,
                "nir_band_index": nir_idx,
            }
    finally:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)


def evaluate_resourcesat_liss4(
    boundary_geojson: dict[str, Any],
    start_date: date,
    end_date: date,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Evaluate Resourcesat-2A LISS-IV (~5.8 m) access & authorised raster ingestion on Bhoonidhi (D03)."""
    settings = Settings()
    if not settings.bhoonidhi_user_id or not settings.bhoonidhi_password:
        return {
            "source": "resourcesat-2a-liss4",
            "status": "blocked",
            "resolution_m": 5.8,
            "reason": "registration_and_api_enablement_required",
            "terms_checked": True,
            "note": (
                "Unavailable under ₹0 anonymous setup: Bhoonidhi Resourcesat-2A LISS-IV (5.8 m) "
                "falls below the 5 m blanket open-download threshold under Indian Space Policy and "
                "requires registered BHOONIDHI_USER_ID / BHOONIDHI_PASSWORD credentials plus "
                "NRSC API authorization (bhoonidhi@nrsc.gov.in)."
            ),
        }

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
                "note": "Bhoonidhi rejected the configured account credentials or account lacks LISS-IV API access.",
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

        bounds = shape(boundary_geojson).bounds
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
                "note": "No Resourcesat-2A LISS-IV passes covered this field in the date window.",
            }

        first = items[0] if isinstance(items[0], dict) else {}
        assets = first.get("assets") or {}
        dl_href = (
            first.get("download_url")
            or (assets.get("multispectral") or {}).get("href")
            or (assets.get("data") or {}).get("href")
        )
        if not dl_href:
            return {
                "source": "resourcesat-2a-liss4",
                "status": "blocked",
                "resolution_m": 5.8,
                "reason": "order_fulfilment_external",
                "scene_count": len(items),
                "note": (
                    f"Found {len(items)} Bhoonidhi LISS-IV product(s), but direct raster download links "
                    "are unavailable without manual/async archive order fulfilment."
                ),
            }

        clip_res = _clip_authorized_spectral_raster(
            href=str(dl_href),
            boundary_geojson=boundary_geojson,
            red_band_index=2,
            nir_band_index=3,
            headers={"Authorization": f"Bearer {token}"},
            client=http,
        )
        if clip_res["status"] != "ready":
            return {
                "source": "resourcesat-2a-liss4",
                "status": clip_res["status"],
                "resolution_m": 5.8,
                "reason": clip_res["reason"],
                "note": f"Authorized LISS-IV ingestion did not succeed ({clip_res['reason']}).",
            }
        return {
            "source": "resourcesat-2a-liss4",
            "status": "ready",
            "scene_id": str(first.get("id") or "liss4-product"),
            "observed_at": (first.get("properties") or {}).get("datetime") or first.get("acquired_at"),
            "resolution_m": clip_res["resolution_m"],
            "valid_pixels": clip_res["valid_pixels"],
            "median_ndvi": clip_res["median_ndvi"],
            "note": (
                f"Authorized Bhoonidhi LISS-IV ({clip_res['resolution_m']} m) clipped cleanly across "
                f"{clip_res['valid_pixels']} pixel(s) with median greenness {clip_res['median_ndvi']:.2f}."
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
            "assets": f.get("assets") or {},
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
            "scenes": [{k: v for k, v in s.items() if k != "assets"} for s in scenes[:3]],
            "note": (
                f"Unavailable without DLR EOC account: STAC found {len(scenes)} EnMAP L2A scene(s) with "
                f"{adequacy['pure_unmixed_pixels']} unmixed 30 m pixels, but asset downloads require "
                "registered DLR UMS Basic Auth credentials (DLR_EOC_USERNAME / DLR_EOC_PASSWORD; "
                "institutional email or exemption via enmap_registration@dlr.de)."
            ),
        }

    top = scenes[0]
    assets = top.get("assets") or {}
    hsi_href = (
        (assets.get("spectral-image") or {}).get("href")
        or (assets.get("vnir-swir") or {}).get("href")
        or next((a.get("href") for a in assets.values() if isinstance(a, dict) and str(a.get("href", "")).lower().endswith((".tif", ".tiff"))), None)
    )
    if not hsi_href:
        return {
            "source": "enmap",
            "status": "blocked",
            "resolution_m": 30.0,
            "reason": "enmap_asset_href_missing",
            "adequacy": adequacy,
            "scenes": [{k: v for k, v in s.items() if k != "assets"} for s in scenes[:3]],
            "note": "EnMAP STAC item did not expose a direct GeoTIFF asset URL.",
        }

    meta_href = (assets.get("metadata") or {}).get("href")
    enmap_auth = (settings.dlr_eoc_username, settings.dlr_eoc_password.get_secret_value())
    enmap_wavelengths: list[float] | None = None
    if meta_href and str(meta_href).lower().endswith(".xml"):
        try:
            own_meta = client is None
            http_meta = client or httpx.Client(timeout=20.0, follow_redirects=True)
            try:
                mresp = http_meta.get(str(meta_href), auth=enmap_auth)
                if mresp.status_code == 200:
                    enmap_wavelengths = parse_enmap_metadata_xml(mresp.text)
            finally:
                if own_meta:
                    http_meta.close()
        except httpx.HTTPError:
            pass

    clip_res = _clip_authorized_spectral_raster(
        href=str(hsi_href),
        boundary_geojson=boundary_geojson,
        red_band_index=None,
        nir_band_index=None,
        wavelengths_nm=enmap_wavelengths,
        auth=enmap_auth,
        client=client,
    )
    if clip_res["status"] != "ready":
        return {
            "source": "enmap",
            "status": clip_res["status"],
            "resolution_m": 30.0,
            "reason": clip_res["reason"],
            "adequacy": adequacy,
            "scenes": [{k: v for k, v in s.items() if k != "assets"} for s in scenes[:3]],
            "note": f"Authorized EnMAP hyperspectral ingestion failed ({clip_res['reason']}).",
        }
    return {
        "source": "enmap",
        "status": "ready",
        "scene_id": top["scene_id"],
        "observed_at": top.get("observed_at"),
        "resolution_m": clip_res["resolution_m"],
        "adequacy": adequacy,
        "valid_pixels": clip_res["valid_pixels"],
        "median_ndvi": clip_res["median_ndvi"],
        "band_mapping_mode": clip_res.get("band_mapping_mode"),
        "red_band_index": clip_res.get("red_band_index"),
        "nir_band_index": clip_res.get("nir_band_index"),
        "note": (
            f"Authorized EnMAP ({clip_res['resolution_m']} m, {clip_res.get('band_mapping_mode')}) clipped cleanly across "
            f"{adequacy['pure_unmixed_pixels']} unmixed interior pixels (median narrowband metric {clip_res['median_ndvi']:.2f})."
        ),
    }
