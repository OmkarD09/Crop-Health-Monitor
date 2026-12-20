"""Bounded local GeoTIFF / ENVI hyperspectral workbench (pure NumPy, research-only)."""
from __future__ import annotations

import base64
from pathlib import Path
import re
import tempfile
from typing import Any

import numpy as np
import rasterio
from rasterio.enums import Resampling

from app.geospatial import (
    STATUS_INVALID,
    STATUS_VALID,
    _render_ndvi_rgba,
    compute_ndre,
    compute_ndvi,
    encode_rgba_png,
)
from app.ml_eval import run_isolation_forest, run_kmeans_zones, standardize_features
from app.providers_extra import parse_wavelengths_from_descriptions, select_spectral_band_indices

MAX_LAB_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_LAB_GRID_DIM = 192


def parse_envi_hdr(hdr_text: str) -> dict[str, Any]:
    """Parse wavelength centers (nm) and band names from an ENVI .hdr sidecar string."""
    out: dict[str, Any] = {}
    wl_match = re.search(r"wavelength\s*=\s*\{([^}]*)\}", hdr_text, flags=re.IGNORECASE | re.DOTALL)
    if wl_match:
        vals: list[float] = []
        for tok in wl_match.group(1).replace("\n", ",").split(","):
            t = tok.strip()
            if not t:
                continue
            try:
                vals.append(float(t))
            except ValueError:
                continue
        if vals:
            units_match = re.search(r"wavelength units\s*=\s*([^\r\n]+)", hdr_text, flags=re.IGNORECASE)
            unit = units_match.group(1).strip().lower() if units_match else "nanometers"
            if "micrometer" in unit or unit == "um":
                vals = [v * 1000.0 for v in vals]
            out["wavelengths_nm"] = vals

    names_match = re.search(r"band names\s*=\s*\{([^}]*)\}", hdr_text, flags=re.IGNORECASE | re.DOTALL)
    if names_match:
        out["band_names"] = [t.strip() for t in names_match.group(1).replace("\n", ",").split(",") if t.strip()]
    return out


def analyze_local_hyperspectral_tiff(
    tif_bytes: bytes,
    hdr_text: str | None = None,
    filename: str = "upload.tif",
) -> dict[str, Any]:
    """Inspect a local GeoTIFF + optional ENVI .hdr cube using pure NumPy PCA, K-Means & Isolation Forest."""
    if not tif_bytes:
        raise ValueError("Uploaded GeoTIFF file is empty.")
    if len(tif_bytes) > MAX_LAB_UPLOAD_BYTES:
        raise ValueError("Uploaded GeoTIFF exceeds the 25 MB laptop memory safety limit.")

    hdr_meta = parse_envi_hdr(hdr_text) if hdr_text else {}
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".tif", delete=False) as tf:
            tf.write(tif_bytes)
            tmp_path = Path(tf.name)

        with rasterio.open(tmp_path) as src:
            if src.count < 2:
                raise ValueError("GeoTIFF must contain at least 2 spectral bands (Red & NIR).")

            scale_down = max(src.width / MAX_LAB_GRID_DIM, src.height / MAX_LAB_GRID_DIM, 1.0)
            out_w = max(1, int(round(src.width / scale_down)))
            out_h = max(1, int(round(src.height / scale_down)))
            cube = src.read(out_shape=(src.count, out_h, out_w), resampling=Resampling.nearest).astype(np.float64)
            nodata = src.nodata
            scales = src.scales or (1.0,) * src.count
            offsets = src.offsets or (0.0,) * src.count
            src_crs = src.crs.to_string() if src.crs else None
            res_xy = [round(float(src.res[0]), 2), round(float(src.res[1]), 2)]
            wl = hdr_meta.get("wavelengths_nm") or parse_wavelengths_from_descriptions(src.descriptions)
            orig_w, orig_h, band_count = src.width, src.height, src.count
    except rasterio.errors.RasterioError as exc:
        raise ValueError("Could not read uploaded file as a valid GeoTIFF raster.") from exc
    finally:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)

    invalid_mask = ~np.all(np.isfinite(cube), axis=0)
    if nodata is not None and np.isfinite(float(nodata)):
        invalid_mask = invalid_mask | np.any(cube == float(nodata), axis=0)

    for b in range(band_count):
        sc = float(scales[b]) if b < len(scales) and scales[b] is not None else 1.0
        off = float(offsets[b]) if b < len(offsets) and offsets[b] is not None else 0.0
        cube[b] = cube[b] * sc + off
    cube = np.clip(cube, 0.0, None)

    valid = ~invalid_mask
    if int(np.sum(valid)) < 8:
        raise ValueError("Uploaded GeoTIFF has fewer than 8 valid pixels.")

    red_idx, nir_idx, re_idx, mapping_mode = select_spectral_band_indices(
        band_count,
        wl if isinstance(wl, list) and len(wl) == band_count else None,
    )
    red_arr = cube[red_idx - 1]
    nir_arr = cube[nir_idx - 1]
    ndvi = compute_ndvi(nir_arr, red_arr, valid_mask=valid)
    ndvi_vals = ndvi[valid & np.isfinite(ndvi)]
    if ndvi_vals.size == 0:
        raise ValueError("Could not compute valid NDVI from selected bands.")

    status_arr = np.full((out_h, out_w), STATUS_INVALID, dtype=np.int32)
    status_arr[valid & np.isfinite(ndvi)] = STATUS_VALID
    ndvi_png_b64 = base64.b64encode(encode_rgba_png(_render_ndvi_rgba(ndvi, status_arr))).decode("ascii")

    ndre_stats = None
    if re_idx is not None and re_idx != nir_idx and re_idx != red_idx:
        ndre = compute_ndre(nir_arr, cube[re_idx - 1], valid_mask=valid)
        ndre_vals = ndre[valid & np.isfinite(ndre)]
        if ndre_vals.size > 0:
            ndre_stats = {
                "mean": round(float(np.mean(ndre_vals)), 4),
                "median": round(float(np.median(ndre_vals)), 4),
                "band_index": re_idx,
            }

    # Prepare pixel x band matrix for pure-NumPy PCA, K-Means & Isolation Forest.
    pix_features = cube[:, valid].T  # shape (N_valid, band_count)
    x_std = standardize_features(pix_features)
    n_pix = x_std.shape[0]
    if n_pix >= 3:
        _, svals, _ = np.linalg.svd(x_std, full_matrices=False)
        var = svals ** 2
        total_var = float(np.sum(var)) or 1.0
        pca_ratio = [round(float(v / total_var), 4) for v in var[:3]]
    else:
        pca_ratio = [1.0]

    labels, _ = run_kmeans_zones(pix_features, k=min(4, n_pix))
    cluster_counts = {f"cluster_{i + 1}": int(np.sum(labels == i)) for i in range(int(labels.max()) + 1)}
    anomalies, _ = run_isolation_forest(pix_features, contamination=0.05)
    anomaly_count = int(np.sum(anomalies))

    # Downsampled spectral curve across valid pixels (at most 48 points).
    band_means = np.mean(pix_features, axis=0)
    step = max(1, band_count // 48)
    profile = [
        {
            "band": b + 1,
            "wavelength_nm": round(float(wl[b]), 1) if isinstance(wl, list) and b < len(wl) else None,
            "mean_reflectance": round(float(band_means[b]), 4),
        }
        for b in range(0, band_count, step)
    ]

    return {
        "research_only": True,
        "disclaimer": (
            "Uploaded local research artifact only; never merged into live farm analyses, field alerts, or "
            "crop disease diagnoses."
        ),
        "filename": filename,
        "raster_metadata": {
            "width": orig_w,
            "height": orig_h,
            "sampled_width": out_w,
            "sampled_height": out_h,
            "band_count": band_count,
            "crs": src_crs,
            "resolution": res_xy,
            "valid_pixels": int(np.sum(valid)),
        },
        "band_selection": {
            "mode": mapping_mode,
            "red_band": red_idx,
            "nir_band": nir_idx,
            "red_edge_band": re_idx,
            "has_envi_hdr": bool(hdr_text),
        },
        "ndvi_stats": {
            "min": round(float(np.min(ndvi_vals)), 4),
            "max": round(float(np.max(ndvi_vals)), 4),
            "mean": round(float(np.mean(ndvi_vals)), 4),
            "median": round(float(np.median(ndvi_vals)), 4),
        },
        "ndre_stats": ndre_stats,
        "pca_explained_variance_ratio": pca_ratio,
        "kmeans_clusters": cluster_counts,
        "anomaly_pixels": anomaly_count,
        "anomaly_percentage": round(100.0 * anomaly_count / max(n_pix, 1), 2),
        "spectral_profile": profile,
        "ndvi_preview_data_url": f"data:image/png;base64,{ndvi_png_b64}",
    }
