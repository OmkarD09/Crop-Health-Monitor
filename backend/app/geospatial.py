"""Sentinel-2 raster windowing, calibration, masking, NDVI and area reconciliation (S02)."""
from __future__ import annotations

from dataclasses import dataclass, field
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
class IndexLayerOutput:
    """Rendered measurement layer with true native resolution and inspection values."""

    layer_key: str
    source: str
    label: str
    native_resolution_m: float
    width: int
    height: int
    bounds_wgs84: list[list[float]]
    crs: str
    stats: dict[str, float | None]
    png_bytes: bytes
    grid_values: list[float | None]
    status_grid: list[int]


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
    extra_layers: list[IndexLayerOutput] = field(default_factory=list)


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


def compute_normalized_difference(
    band_a: np.ndarray,
    band_b: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Calculate (A - B) / (A + B) with zero-denominator and non-finite masking."""
    a_f = np.asarray(band_a, dtype=np.float64)
    b_f = np.asarray(band_b, dtype=np.float64)
    denom = a_f + b_f

    usable = np.isfinite(a_f) & np.isfinite(b_f) & np.isfinite(denom) & (denom > 0.0)
    if valid_mask is not None:
        usable = usable & np.asarray(valid_mask, dtype=bool)

    out = np.full(a_f.shape, np.nan, dtype=np.float64)
    out[usable] = np.clip((a_f[usable] - b_f[usable]) / denom[usable], -1.0, 1.0)
    return out


def compute_ndvi(
    nir: np.ndarray,
    red: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Calculate NDVI = (B8 - B4) / (B8 + B4) with zero-denominator masking."""
    return compute_normalized_difference(nir, red, valid_mask=valid_mask)


def compute_ndre(
    nir_narrow: np.ndarray,
    red_edge: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Calculate NDRE = (B8A - B5) / (B8A + B5) using 20 m red-edge and narrow NIR."""
    return compute_normalized_difference(nir_narrow, red_edge, valid_mask=valid_mask)


def compute_ndmi(
    nir_narrow: np.ndarray,
    swir1: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Calculate NDMI = (B8A - B11) / (B8A + B11) using 20 m narrow NIR and SWIR1."""
    return compute_normalized_difference(nir_narrow, swir1, valid_mask=valid_mask)


def compute_ndwi(
    green: np.ndarray,
    nir: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Calculate open-water NDWI = (B3 - B8) / (B3 + B8) at 10 m."""
    return compute_normalized_difference(green, nir, valid_mask=valid_mask)


def compute_evi(
    nir: np.ndarray,
    red: np.ndarray,
    blue: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Calculate EVI = 2.5 * (B8 - B4) / (B8 + 6*B4 - 7.5*B2 + 1) with denominator masking."""
    nir_f = np.asarray(nir, dtype=np.float64)
    red_f = np.asarray(red, dtype=np.float64)
    blue_f = np.asarray(blue, dtype=np.float64)
    denom = nir_f + 6.0 * red_f - 7.5 * blue_f + 1.0

    usable = np.isfinite(nir_f) & np.isfinite(red_f) & np.isfinite(blue_f) & (np.abs(denom) > 1e-6)
    if valid_mask is not None:
        usable = usable & np.asarray(valid_mask, dtype=bool)

    out = np.full(nir_f.shape, np.nan, dtype=np.float64)
    out[usable] = np.clip(2.5 * (nir_f[usable] - red_f[usable]) / denom[usable], -1.0, 1.0)
    return out


def compute_savi(
    nir: np.ndarray,
    red: np.ndarray,
    valid_mask: np.ndarray | None = None,
    l_factor: float = 0.5,
) -> np.ndarray:
    """Calculate SAVI = (1 + L) * (B8 - B4) / (B8 + B4 + L) with L=0.5."""
    nir_f = np.asarray(nir, dtype=np.float64)
    red_f = np.asarray(red, dtype=np.float64)
    denom = nir_f + red_f + l_factor

    usable = np.isfinite(nir_f) & np.isfinite(red_f) & (denom > 0.0)
    if valid_mask is not None:
        usable = usable & np.asarray(valid_mask, dtype=bool)

    out = np.full(nir_f.shape, np.nan, dtype=np.float64)
    out[usable] = np.clip((1.0 + l_factor) * (nir_f[usable] - red_f[usable]) / denom[usable], -1.0, 1.0)
    return out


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


def _interpolate_palette(val: np.ndarray, kind: str = "vegetation") -> np.ndarray:
    """Map scalar values to RGB stops while keeping missing coverage separate."""
    if kind == "moisture":
        stops = np.array([-0.5, -0.1, 0.05, 0.25, 0.55], dtype=np.float64)
        colors = np.array(
            [
                [198, 128, 72],   # dry soil / low moisture
                [229, 200, 118],  # low-moderate
                [152, 204, 179],  # moderate moisture
                [56, 154, 178],   # moist canopy / damp
                [23, 89, 148],    # open water / high moisture
            ],
            dtype=np.float64,
        )
    elif kind == "radar":
        stops = np.array([-18.0, -12.0, -8.0, -4.0, 2.0], dtype=np.float64)
        colors = np.array(
            [
                [46, 54, 92],     # smooth / low backscatter
                [72, 108, 148],   # low-moderate backscatter
                [88, 158, 146],   # moderate structure/moisture
                [214, 176, 86],   # elevated backscatter
                [196, 84, 62],    # strong backscatter / change
            ],
            dtype=np.float64,
        )
    else:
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


def render_scalar_rgba(values: np.ndarray, status: np.ndarray, palette: str = "vegetation") -> np.ndarray:
    """Render any scalar raster layer; masked pixels stay neutral grey and never appear healthy."""
    height, width = status.shape
    rgba = np.zeros((height, width, 4), dtype=np.uint8)
    inside = status != STATUS_OUTSIDE
    valid = (status == STATUS_VALID) & np.isfinite(values)

    if np.any(valid):
        rgba[valid, :3] = _interpolate_palette(values[valid], kind=palette)
        rgba[valid, 3] = 255

    unknown_inside = inside & ~valid
    if np.any(unknown_inside):
        rgba[unknown_inside, :3] = np.array([150, 163, 155], dtype=np.uint8)
        rgba[unknown_inside, 3] = 235
    return rgba


def _render_ndvi_rgba(ndvi: np.ndarray, status: np.ndarray) -> np.ndarray:
    return render_scalar_rgba(ndvi, status, palette="vegetation")


def grid_bounds_wgs84(
    dst_crs: rasterio.CRS,
    dst_transform: rasterio.Affine,
    dst_width: int,
    dst_height: int,
) -> list[list[float]]:
    """Compute Leaflet [[south, west], [north, east]] bounds for a grid."""
    to_wgs84 = Transformer.from_crs(dst_crs, "EPSG:4326", always_xy=True)
    x_left, y_top = dst_transform.c, dst_transform.f
    x_right = x_left + dst_width * dst_transform.a
    y_bottom = y_top + dst_height * dst_transform.e
    lons, lats = to_wgs84.transform(
        [x_left, x_right, x_right, x_left],
        [y_top, y_top, y_bottom, y_bottom],
    )
    return [[float(min(lats)), float(min(lons))], [float(max(lats)), float(max(lons))]]


def summarize_grid(values: np.ndarray, valid_mask: np.ndarray) -> dict[str, float | None]:
    """Compute summary statistics strictly over unmasked valid pixels."""
    valid_vals = values[valid_mask & np.isfinite(values)]
    if valid_vals.size == 0:
        return {"min": None, "max": None, "mean": None, "median": None}
    return {
        "min": round(float(np.min(valid_vals)), 4),
        "max": round(float(np.max(valid_vals)), 4),
        "mean": round(float(np.mean(valid_vals)), 4),
        "median": round(float(np.median(valid_vals)), 4),
    }


def build_index_layer(
    *,
    layer_key: str,
    source: str,
    label: str,
    values: np.ndarray,
    status: np.ndarray,
    overlap: np.ndarray,
    native_resolution_m: float,
    bounds_wgs84: list[list[float]],
    crs: str,
    palette: str,
) -> IndexLayerOutput:
    """Package a computed scalar grid into PNG bytes, stats and inspection values."""
    local_status = status.copy()
    local_valid = local_status == STATUS_VALID
    local_status[local_valid & ~np.isfinite(values)] = STATUS_INVALID
    local_valid = local_status == STATUS_VALID

    total_ov = float(np.sum(overlap))
    valid_ov = float(np.sum(overlap[local_valid]))
    valid_fraction = round(float(np.clip(valid_ov / total_ov, 0.0, 1.0)), 4) if total_ov > 0 else 0.0

    stats = summarize_grid(values, local_valid)
    stats["valid_fraction"] = valid_fraction

    return IndexLayerOutput(
        layer_key=layer_key,
        source=source,
        label=label,
        native_resolution_m=native_resolution_m,
        width=int(values.shape[1]),
        height=int(values.shape[0]),
        bounds_wgs84=bounds_wgs84,
        crs=crs,
        stats=stats,
        png_bytes=encode_rgba_png(render_scalar_rgba(values, local_status, palette=palette)),
        grid_values=[round(float(v), 4) if np.isfinite(v) else None for v in values.ravel()],
        status_grid=[int(s) for s in local_status.ravel()],
    )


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

    stats_10m = summarize_grid(ndvi, valid_mask)
    ndvi_min = stats_10m["min"]
    ndvi_max = stats_10m["max"]
    ndvi_mean = stats_10m["mean"]
    ndvi_median = stats_10m["median"]

    bounds_wgs84 = grid_bounds_wgs84(dst_crs, dst_transform, dst_width, dst_height)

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

    # D01 extra optical indices at native 10 m and native 20 m resolutions.
    extra_layers: list[IndexLayerOutput] = []
    res_10m = float(abs(dst_transform.a))
    crs_str = dst_crs.to_string()
    # Recompute 10 m base validity without zero-(nir+red) bias for other 10 m formulas.
    status_10m_base = np.full((dst_height, dst_width), STATUS_OUTSIDE, dtype=np.int32)
    status_10m_base[inside] = STATUS_VALID
    status_10m_base[inside & (band_invalid | scl_invalid)] = STATUS_INVALID
    status_10m_base[inside & scl_snow] = STATUS_SNOW
    status_10m_base[inside & scl_shadow] = STATUS_SHADOW
    status_10m_base[inside & scl_cloud] = STATUS_CLOUD
    valid_10m_base = status_10m_base == STATUS_VALID

    for key, label, arr, pal in [
        ("ndwi", "NDWI · Water (10 m)", compute_ndwi(green, nir, valid_mask=valid_10m_base), "moisture"),
        ("evi", "EVI · Dense canopy (10 m)", compute_evi(nir, red, blue, valid_mask=valid_10m_base), "vegetation"),
        ("savi", "SAVI · Soil-adjusted (10 m)", compute_savi(nir, red, valid_mask=valid_10m_base), "vegetation"),
    ]:
        extra_layers.append(
            build_index_layer(
                layer_key=key,
                source="sentinel-2",
                label=label,
                values=arr,
                status=status_10m_base,
                overlap=overlap,
                native_resolution_m=res_10m,
                bounds_wgs84=bounds_wgs84,
                crs=crs_str,
                palette=pal,
            )
        )

    if {"rededge1", "nir08", "swir16"}.issubset(scene.assets):
        extra_layers.extend(
            _compute_20m_indices(scene, farm_wgs84)
        )

    return ProcessedScene(
        width=dst_width,
        height=dst_height,
        bounds_wgs84=bounds_wgs84,
        pixel_size_m=res_10m,
        crs=crs_str,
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
        extra_layers=extra_layers,
    )


def _compute_20m_indices(scene: SceneCandidate, farm_wgs84: shapely.Geometry) -> list[IndexLayerOutput]:
    """Compute NDRE and NDMI on their true native 20 m grid without upsampling."""
    nir08_asset = scene.assets["nir08"]
    try:
        with rasterio.open(nir08_asset.href) as ref20:
            if ref20.crs is None:
                return []
            dst_crs = ref20.crs
            to_utm = Transformer.from_crs("EPSG:4326", dst_crs, always_xy=True)
            farm_proj = shapely.transform(
                farm_wgs84, lambda xy: np.column_stack(to_utm.transform(xy[:, 0], xy[:, 1]))
            )
            minx, miny, maxx, maxy = farm_proj.bounds
            pad = max(abs(ref20.transform.a), abs(ref20.transform.e))
            raw_win = from_bounds(minx - pad, miny - pad, maxx + pad, maxy + pad, transform=ref20.transform)
            col_off = max(0, int(np.floor(raw_win.col_off)))
            row_off = max(0, int(np.floor(raw_win.row_off)))
            col_end = min(ref20.width, int(np.ceil(raw_win.col_off + raw_win.width)))
            row_end = min(ref20.height, int(np.ceil(raw_win.row_off + raw_win.height)))
            if col_end <= col_off or row_end <= row_off:
                return []
            w20, h20 = col_end - col_off, row_end - row_off
            win20 = Window(col_off, row_off, w20, h20)
            t20 = window_transform(win20, ref20.transform)
            nir08_raw = ref20.read(1, window=win20)
            nir08_scales, nir08_offsets = ref20.scales, ref20.offsets
            nir08_nodata = ref20.nodata if ref20.nodata is not None else nir08_asset.nodata

        re1_raw, re1_scales, re1_offsets, re1_nodata = _read_band_on_grid(
            scene.assets["rededge1"], dst_crs, t20, w20, h20, Resampling.bilinear
        )
        swir_raw, swir_scales, swir_offsets, swir_nodata = _read_band_on_grid(
            scene.assets["swir16"], dst_crs, t20, w20, h20, Resampling.bilinear
        )
        scl_raw, _, _, scl_nodata = _read_band_on_grid(
            scene.assets["scl"], dst_crs, t20, w20, h20, Resampling.nearest
        )
    except Exception:
        return []

    nir08, nir08_bad = calibrate_reflectance(
        nir08_raw, nir08_asset.scale, nir08_asset.offset, nir08_nodata, nir08_scales, nir08_offsets
    )
    re1, re1_bad = calibrate_reflectance(
        re1_raw, scene.assets["rededge1"].scale, scene.assets["rededge1"].offset, re1_nodata, re1_scales, re1_offsets
    )
    swir, swir_bad = calibrate_reflectance(
        swir_raw, scene.assets["swir16"].scale, scene.assets["swir16"].offset, swir_nodata, swir_scales, swir_offsets
    )

    overlap20 = compute_pixel_overlap(farm_proj, t20, w20, h20)
    inside20 = overlap20 > 0.0
    if not np.any(inside20):
        return []

    scl = scl_raw.astype(np.int32)
    scl_invalid = np.isin(scl, list(SCL_INVALID_CLASSES))
    if scl_nodata is not None:
        scl_invalid = scl_invalid | (scl == int(scl_nodata))

    status20 = np.full((h20, w20), STATUS_OUTSIDE, dtype=np.int32)
    status20[inside20] = STATUS_VALID
    status20[inside20 & (nir08_bad | re1_bad | swir_bad | scl_invalid)] = STATUS_INVALID
    status20[inside20 & np.isin(scl, list(SCL_SNOW_CLASSES))] = STATUS_SNOW
    status20[inside20 & np.isin(scl, list(SCL_SHADOW_CLASSES))] = STATUS_SHADOW
    status20[inside20 & np.isin(scl, list(SCL_CLOUD_CLASSES))] = STATUS_CLOUD

    valid20 = status20 == STATUS_VALID
    bounds20 = grid_bounds_wgs84(dst_crs, t20, w20, h20)
    res20 = float(abs(t20.a))
    crs_str = dst_crs.to_string()

    return [
        build_index_layer(
            layer_key="ndre",
            source="sentinel-2",
            label="NDRE · Chlorophyll (20 m)",
            values=compute_ndre(nir08, re1, valid_mask=valid20),
            status=status20,
            overlap=overlap20,
            native_resolution_m=res20,
            bounds_wgs84=bounds20,
            crs=crs_str,
            palette="vegetation",
        ),
        build_index_layer(
            layer_key="ndmi",
            source="sentinel-2",
            label="NDMI · Moisture (20 m)",
            values=compute_ndmi(nir08, swir, valid_mask=valid20),
            status=status20,
            overlap=overlap20,
            native_resolution_m=res20,
            bounds_wgs84=bounds20,
            crs=crs_str,
            palette="moisture",
        ),
    ]
