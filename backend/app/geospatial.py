"""Sentinel-2 raster windowing, calibration, masking, NDVI and area reconciliation (S02)."""
from __future__ import annotations

from dataclasses import dataclass
import struct
from typing import Any
import zlib

import numpy as np
from pyproj import Transformer
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import Window, from_bounds, transform as window_transform
import shapely
from shapely.geometry import shape

from app.satellite import BandAsset, ProviderError, SceneCandidate

ALGORITHM_VERSION = "s2-ndvi-v1"

# Pixel inspection status codes (also shared with frontend legend/inspection).
STATUS_OUTSIDE = 0
STATUS_VALID = 1
STATUS_CLOUD = 2
STATUS_SHADOW = 3
STATUS_SNOW = 4
STATUS_INVALID = 5

STATUS_LABELS: dict[int, str] = {
    STATUS_OUTSIDE: "Outside field boundary",
    STATUS_VALID: "Clear observation",
    STATUS_CLOUD: "Excluded: cloud cover",
    STATUS_SHADOW: "Excluded: cloud shadow",
    STATUS_SNOW: "Excluded: snow or ice",
    STATUS_INVALID: "Excluded: no valid satellite data",
}

# Sentinel-2 L2A Scene Classification Layer (SCL) classes.
SCL_CLOUD_CLASSES = {8, 9, 10}
SCL_SHADOW_CLASSES = {3}
SCL_SNOW_CLASSES = {11}
SCL_INVALID_CLASSES = {0, 1}


@dataclass
class ProcessedScene:
    """Geospatial outputs and area reconciliation for one scene over a field."""

    width: int
    height: int
    bounds_wgs84: list[list[float]]  # [[south, west], [north, east]]
    pixel_size_m: float
    crs: str
    coverage_fraction: float
    valid_area_m2: float
    unknown_area_m2: float
    field_area_m2: float
    utm_area_m2: float
    reconciliation_diff_pct: float
    ndvi_min: float | None
    ndvi_max: float | None
    ndvi_mean: float | None
    ndvi_median: float | None
    exclusions: dict[str, int]
    visible_png: bytes
    ndvi_png: bytes
    ndvi_grid: list[float | None]
    status_grid: list[int]


def calibrate_reflectance(
    raw: np.ndarray,
    scale: float,
    offset: float,
    nodata: float | int | None,
    dataset_scales: tuple[float, ...] = (1.0,),
    dataset_offsets: tuple[float, ...] = (0.0,),
) -> tuple[np.ndarray, np.ndarray]:
    """Apply product scale and offset exactly once, keeping nodata separate."""
    raw_f = raw.astype(np.float64)
    is_nodata = ~np.isfinite(raw_f)
    if nodata is not None and np.isfinite(float(nodata)):
        is_nodata = is_nodata | (raw_f == float(nodata))

    ds_scale = float(dataset_scales[0]) if dataset_scales else 1.0
    ds_offset = float(dataset_offsets[0]) if dataset_offsets else 0.0
    if ds_scale != 1.0 or ds_offset != 0.0:
        applied_scale, applied_offset = ds_scale, ds_offset
    else:
        applied_scale, applied_offset = float(scale), float(offset)

    calibrated = raw_f * applied_scale + applied_offset
    # Sentinel-2 PB 04.00+ BOA offset (-0.1) can produce small negative noise on dark surfaces.
    calibrated = np.clip(calibrated, 0.0, None)
    calibrated[is_nodata] = np.nan
    return calibrated, is_nodata


def compute_ndvi(
    nir: np.ndarray,
    red: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Calculate NDVI = (B8 - B4) / (B8 + B4) with zero-denominator masking."""
    nir_f = np.asarray(nir, dtype=np.float64)
    red_f = np.asarray(red, dtype=np.float64)
    denom = nir_f + red_f

    usable = np.isfinite(nir_f) & np.isfinite(red_f) & np.isfinite(denom) & (denom > 0.0)
    if valid_mask is not None:
        usable = usable & np.asarray(valid_mask, dtype=bool)

    ndvi = np.full(nir_f.shape, np.nan, dtype=np.float64)
    ndvi[usable] = np.clip((nir_f[usable] - red_f[usable]) / denom[usable], -1.0, 1.0)
    return ndvi


def compute_pixel_overlap(
    farm_proj: shapely.Geometry,
    transform: rasterio.Affine,
    width: int,
    height: int,
) -> np.ndarray:
    """Compute exact per-pixel fractional overlap [0, 1] with the projected field polygon."""
    pixel_area = abs(transform.a * transform.e)
    if pixel_area <= 0 or width <= 0 or height <= 0:
        return np.zeros((height, width), dtype=np.float64)

    cols = np.arange(width, dtype=np.float64)
    rows = np.arange(height, dtype=np.float64)
    xs0 = transform.c + cols * transform.a
    xs1 = xs0 + transform.a
    ys0 = transform.f + rows * transform.e
    ys1 = ys0 + transform.e

    xmin = np.minimum(xs0, xs1)[None, :]
    xmax = np.maximum(xs0, xs1)[None, :]
    ymin = np.minimum(ys0, ys1)[:, None]
    ymax = np.maximum(ys0, ys1)[:, None]

    xmin_g, ymin_g, xmax_g, ymax_g = np.broadcast_arrays(xmin, ymin, xmax, ymax)
    boxes = shapely.box(xmin_g.ravel(), ymin_g.ravel(), xmax_g.ravel(), ymax_g.ravel())
    areas = shapely.area(shapely.intersection(boxes, farm_proj))
    fractions = np.clip(areas / pixel_area, 0.0, 1.0).reshape((height, width))
    # Discard negligible floating-point boundary slivers (< 0.1% of a pixel).
    fractions[fractions < 1e-3] = 0.0
    return fractions


def encode_rgba_png(rgba: np.ndarray) -> bytes:
    """Encode a (H, W, 4) uint8 RGBA array as an uncompressed-filter PNG using stdlib zlib."""
    height, width, channels = rgba.shape
    if channels != 4:
        raise ValueError("Expected RGBA array with 4 channels.")

    def chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack("!I", len(payload)) + tag + payload + struct.pack("!I", crc)

    raw_rows = b"".join(b"\x00" + rgba[y].tobytes() for y in range(height))
    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw_rows, level=6))
        + chunk(b"IEND", b"")
    )


def _render_visible_rgba(
    red: np.ndarray,
    green: np.ndarray,
    blue: np.ndarray,
    status: np.ndarray,
) -> np.ndarray:
    """Create natural-colour B4/B3/B2 RGBA image with transparent exterior and honest unknown tint."""
    height, width = status.shape
    rgba = np.zeros((height, width, 4), dtype=np.uint8)
    inside = status != STATUS_OUTSIDE
    valid = status == STATUS_VALID

    channels = []
    for band in (red, green, blue):
        ref = band[valid & np.isfinite(band)]
        if ref.size >= 8:
            lo, hi = np.percentile(ref, [2, 98])
        else:
            ref_any = band[inside & np.isfinite(band)]
            lo, hi = (np.percentile(ref_any, [2, 98]) if ref_any.size >= 4 else (0.01, 0.30))
        if hi <= lo:
            lo, hi = 0.0, max(float(hi), 0.25)
        scaled = np.clip((np.nan_to_num(band, nan=lo) - lo) / (hi - lo), 0.0, 1.0)
        gamma = np.power(scaled, 1.0 / 1.2)
        channels.append((gamma * 255.0).astype(np.uint8))

    rgb = np.stack(channels, axis=-1)
    rgba[inside, :3] = rgb[inside]
    rgba[inside, 3] = 255

    # Softly mute cloudy/invalid pixels inside the field where no clear surface data exists.
    excluded_inside = inside & ~valid
    if np.any(excluded_inside):
        has_finite = excluded_inside & np.isfinite(red) & np.isfinite(green) & np.isfinite(blue)
        no_finite = excluded_inside & ~has_finite
        rgba[has_finite, :3] = (rgb[has_finite].astype(np.float32) * 0.55 + 110.0).clip(0, 255).astype(np.uint8)
        rgba[no_finite, :3] = np.array([150, 163, 155], dtype=np.uint8)
        rgba[excluded_inside, 3] = 235
    return rgba


def _interpolate_palette(val: np.ndarray) -> np.ndarray:
    """Map NDVI [-0.2..1.0] to RGB stops matching the UI legend."""
    stops = np.array([-0.2, 0.0, 0.2, 0.4, 0.6, 0.85], dtype=np.float64)
    colors = np.array(
        [
            [90, 125, 154],   # water / very low
            [216, 178, 92],   # bare soil
            [229, 210, 123],  # sparse vegetation
            [139, 189, 97],   # moderate cover
            [60, 150, 88],    # healthy green
            [13, 82, 50],     # dense green cover
        ],
        dtype=np.float64,
    )
    out = np.zeros(val.shape + (3,), dtype=np.uint8)
    for c in range(3):
        out[..., c] = np.interp(val, stops, colors[:, c]).clip(0, 255).astype(np.uint8)
    return out


def _render_ndvi_rgba(ndvi: np.ndarray, status: np.ndarray) -> np.ndarray:
    """Render NDVI colour map; masked pixels stay neutral grey and never appear healthy green."""
    height, width = status.shape
    rgba = np.zeros((height, width, 4), dtype=np.uint8)
    inside = status != STATUS_OUTSIDE
    valid = (status == STATUS_VALID) & np.isfinite(ndvi)

    if np.any(valid):
        rgba[valid, :3] = _interpolate_palette(ndvi[valid])
        rgba[valid, 3] = 255

    unknown_inside = inside & ~valid
    if np.any(unknown_inside):
        rgba[unknown_inside, :3] = np.array([150, 163, 155], dtype=np.uint8)
        rgba[unknown_inside, 3] = 235
    return rgba


def _read_band_on_grid(
    asset: BandAsset,
    dst_crs: rasterio.CRS,
    dst_transform: rasterio.Affine,
    dst_width: int,
    dst_height: int,
    resampling: Resampling,
) -> tuple[np.ndarray, tuple[float, ...], tuple[float, ...], float | int | None]:
    """Read only the target window aligned to the reference 10 m grid."""
    with rasterio.open(asset.href) as src:
        ds_scales = src.scales
        ds_offsets = src.offsets
        ds_nodata = src.nodata if src.nodata is not None else asset.nodata

        same_crs = src.crs == dst_crs
        same_res = (
            abs(abs(src.transform.a) - abs(dst_transform.a)) < 1e-6
            and abs(abs(src.transform.e) - abs(dst_transform.e)) < 1e-6
        )
        dx = (dst_transform.c - src.transform.c) / src.transform.a
        dy = (dst_transform.f - src.transform.f) / src.transform.e
        aligned_origin = abs(dx - round(dx)) < 1e-6 and abs(dy - round(dy)) < 1e-6

        if same_crs and same_res and aligned_origin:
            win = Window(int(round(dx)), int(round(dy)), dst_width, dst_height)
            fill = ds_nodata if ds_nodata is not None else 0
            arr = src.read(1, window=win, boundless=True, fill_value=fill)
            return arr, ds_scales, ds_offsets, ds_nodata

        with WarpedVRT(
            src,
            crs=dst_crs,
            transform=dst_transform,
            width=dst_width,
            height=dst_height,
            resampling=resampling,
        ) as vrt:
            arr = vrt.read(1)
            return arr, ds_scales, ds_offsets, ds_nodata


def process_scene_for_farm(
    scene: SceneCandidate,
    boundary_geojson: dict[str, Any],
    field_area_m2: float,
) -> ProcessedScene | None:
    """Read minimal Sentinel-2 windows, align bands, compute NDVI and reconcile area."""
    farm_wgs84 = shape(boundary_geojson)
    red_asset = scene.assets["red"]

    try:
        with rasterio.open(red_asset.href) as ref_src:
            if ref_src.crs is None:
                raise ProviderError("provider_bad_response", "Satellite raster has no coordinate system.")
            dst_crs = ref_src.crs
            to_utm = Transformer.from_crs("EPSG:4326", dst_crs, always_xy=True)
            farm_proj = shapely.transform(farm_wgs84, lambda xy: np.column_stack(to_utm.transform(xy[:, 0], xy[:, 1])))

            minx, miny, maxx, maxy = farm_proj.bounds
            pad = max(abs(ref_src.transform.a), abs(ref_src.transform.e))
            raw_win = from_bounds(minx - pad, miny - pad, maxx + pad, maxy + pad, transform=ref_src.transform)
            col_off = max(0, int(np.floor(raw_win.col_off)))
            row_off = max(0, int(np.floor(raw_win.row_off)))
            col_end = min(ref_src.width, int(np.ceil(raw_win.col_off + raw_win.width)))
            row_end = min(ref_src.height, int(np.ceil(raw_win.row_off + raw_win.height)))
            if col_end <= col_off or row_end <= row_off:
                return None

            dst_width = col_end - col_off
            dst_height = row_end - row_off
            ref_window = Window(col_off, row_off, dst_width, dst_height)
            dst_transform = window_transform(ref_window, ref_src.transform)
            red_raw = ref_src.read(1, window=ref_window)
            red_scales, red_offsets = ref_src.scales, ref_src.offsets
            red_nodata = ref_src.nodata if ref_src.nodata is not None else red_asset.nodata

        green_raw, green_scales, green_offsets, green_nodata = _read_band_on_grid(
            scene.assets["green"], dst_crs, dst_transform, dst_width, dst_height, Resampling.bilinear
        )
        blue_raw, blue_scales, blue_offsets, blue_nodata = _read_band_on_grid(
            scene.assets["blue"], dst_crs, dst_transform, dst_width, dst_height, Resampling.bilinear
        )
        nir_raw, nir_scales, nir_offsets, nir_nodata = _read_band_on_grid(
            scene.assets["nir"], dst_crs, dst_transform, dst_width, dst_height, Resampling.bilinear
        )
        scl_raw, _, _, scl_nodata = _read_band_on_grid(
            scene.assets["scl"], dst_crs, dst_transform, dst_width, dst_height, Resampling.nearest
        )
    except ProviderError:
        raise
    except rasterio.errors.RasterioIOError as exc:
        raise ProviderError(
            "provider_unavailable",
            "Could not read satellite imagery pixels from the provider.",
        ) from exc
    except Exception as exc:
        raise ProviderError(
            "provider_bad_response",
            "Satellite imagery could not be processed.",
        ) from exc

    red, red_bad = calibrate_reflectance(
        red_raw, red_asset.scale, red_asset.offset, red_nodata, red_scales, red_offsets
    )
    green, green_bad = calibrate_reflectance(
        green_raw, scene.assets["green"].scale, scene.assets["green"].offset, green_nodata, green_scales, green_offsets
    )
    blue, blue_bad = calibrate_reflectance(
        blue_raw, scene.assets["blue"].scale, scene.assets["blue"].offset, blue_nodata, blue_scales, blue_offsets
    )
    nir, nir_bad = calibrate_reflectance(
        nir_raw, scene.assets["nir"].scale, scene.assets["nir"].offset, nir_nodata, nir_scales, nir_offsets
    )

    overlap = compute_pixel_overlap(farm_proj, dst_transform, dst_width, dst_height)
    inside = overlap > 0.0
    if not np.any(inside):
        return None

    scl = scl_raw.astype(np.int32)
    scl_cloud = np.isin(scl, list(SCL_CLOUD_CLASSES))
    scl_shadow = np.isin(scl, list(SCL_SHADOW_CLASSES))
    scl_snow = np.isin(scl, list(SCL_SNOW_CLASSES))
    scl_invalid = np.isin(scl, list(SCL_INVALID_CLASSES))
    if scl_nodata is not None:
        scl_invalid = scl_invalid | (scl == int(scl_nodata))

    band_invalid = red_bad | green_bad | blue_bad | nir_bad
    zero_denom = (nir + red) <= 0.0

    status = np.full((dst_height, dst_width), STATUS_OUTSIDE, dtype=np.int32)
    status[inside] = STATUS_VALID
    status[inside & (band_invalid | scl_invalid | zero_denom)] = STATUS_INVALID
    status[inside & scl_snow] = STATUS_SNOW
    status[inside & scl_shadow] = STATUS_SHADOW
    status[inside & scl_cloud] = STATUS_CLOUD

    valid_mask = status == STATUS_VALID
    ndvi = compute_ndvi(nir, red, valid_mask=valid_mask)
    # Any pixel whose NDVI ended up non-finite is marked invalid.
    status[valid_mask & ~np.isfinite(ndvi)] = STATUS_INVALID
    valid_mask = status == STATUS_VALID

    pixel_area = abs(dst_transform.a * dst_transform.e)
    utm_area_m2 = float(farm_proj.area)
    total_overlap_area = float(np.sum(overlap) * pixel_area)
    valid_overlap_area = float(np.sum(overlap[valid_mask]) * pixel_area)

    coverage_fraction = float(np.clip(valid_overlap_area / total_overlap_area, 0.0, 1.0)) if total_overlap_area > 0 else 0.0
    valid_area_m2 = coverage_fraction * field_area_m2
    unknown_area_m2 = field_area_m2 - valid_area_m2
    reconciliation_diff_pct = (
        abs(total_overlap_area - field_area_m2) / field_area_m2 * 100.0
        if field_area_m2 > 0
        else 0.0
    )

    valid_ndvi = ndvi[valid_mask]
    if valid_ndvi.size > 0:
        ndvi_min = round(float(np.min(valid_ndvi)), 4)
        ndvi_max = round(float(np.max(valid_ndvi)), 4)
        ndvi_mean = round(float(np.mean(valid_ndvi)), 4)
        ndvi_median = round(float(np.median(valid_ndvi)), 4)
    else:
        ndvi_min = ndvi_max = ndvi_mean = ndvi_median = None

    to_wgs84 = Transformer.from_crs(dst_crs, "EPSG:4326", always_xy=True)
    x_left, y_top = dst_transform.c, dst_transform.f
    x_right = x_left + dst_width * dst_transform.a
    y_bottom = y_top + dst_height * dst_transform.e
    corners_x = [x_left, x_right, x_right, x_left]
    corners_y = [y_top, y_top, y_bottom, y_bottom]
    lons, lats = to_wgs84.transform(corners_x, corners_y)
    bounds_wgs84 = [
        [float(min(lats)), float(min(lons))],
        [float(max(lats)), float(max(lons))],
    ]

    visible_png = encode_rgba_png(_render_visible_rgba(red, green, blue, status))
    ndvi_png = encode_rgba_png(_render_ndvi_rgba(ndvi, status))

    ndvi_grid: list[float | None] = [
        round(float(v), 4) if np.isfinite(v) else None for v in ndvi.ravel()
    ]
    status_grid: list[int] = [int(s) for s in status.ravel()]

    exclusions = {
        "valid_pixels": int(np.sum(status == STATUS_VALID)),
        "cloud_pixels": int(np.sum(status == STATUS_CLOUD)),
        "cloud_shadow_pixels": int(np.sum(status == STATUS_SHADOW)),
        "snow_pixels": int(np.sum(status == STATUS_SNOW)),
        "invalid_pixels": int(np.sum(status == STATUS_INVALID)),
        "outside_pixels": int(np.sum(status == STATUS_OUTSIDE)),
    }

    return ProcessedScene(
        width=dst_width,
        height=dst_height,
        bounds_wgs84=bounds_wgs84,
        pixel_size_m=float(abs(dst_transform.a)),
        crs=dst_crs.to_string(),
        coverage_fraction=coverage_fraction,
        valid_area_m2=valid_area_m2,
        unknown_area_m2=unknown_area_m2,
        field_area_m2=field_area_m2,
        utm_area_m2=utm_area_m2,
        reconciliation_diff_pct=round(reconciliation_diff_pct, 4),
        ndvi_min=ndvi_min,
        ndvi_max=ndvi_max,
        ndvi_mean=ndvi_mean,
        ndvi_median=ndvi_median,
        exclusions=exclusions,
        visible_png=visible_png,
        ndvi_png=ndvi_png,
        ndvi_grid=ndvi_grid,
        status_grid=status_grid,
    )
