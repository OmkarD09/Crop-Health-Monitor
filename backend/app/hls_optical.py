"""Free Planetary Computer 30 m HLS / Landsat optical cloud fallback with Fmask & QA_PIXEL masking."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any

import httpx
import numpy as np
from pyproj import Transformer
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
import shapely
from shapely.geometry import shape

from app.database import Settings
from app.geospatial import (
    STATUS_CLOUD,
    STATUS_INVALID,
    STATUS_OUTSIDE,
    STATUS_SHADOW,
    STATUS_SNOW,
    STATUS_VALID,
    IndexLayerOutput,
    _read_band_on_grid,
    build_index_layer,
    calibrate_reflectance,
    compute_ndvi,
    compute_pixel_overlap,
    grid_bounds_wgs84,
)
from app.providers_extra import MIN_ENMAP_UNMIXED_PIXELS, assess_enmap_unmixed_pixels
from app.satellite import BandAsset, ProviderError, _parse_datetime

HLS_LANDSAT_COLLECTIONS = ["hls2-s30", "hls2-l30", "landsat-c2-l2"]


@dataclass(frozen=True)
class Optical30mScene:
    """Normalized Planetary Computer 30 m HLS / Landsat scene."""

    provider: str
    collection: str
    scene_id: str
    acquired_at: datetime
    crs: str | None
    cloud_cover: float | None
    red_asset: BandAsset
    nir_asset: BandAsset
    qa_asset: BandAsset
    qa_kind: str  # "fmask" | "qa_pixel"


@dataclass
class Optical30mResult:
    """Outcome of 30 m optical fallback kept strictly at native 30 m resolution."""

    status: str  # "ready" | "no_data" | "insufficient_pixels" | "failed"
    scene: Optical30mScene | None = None
    layer: IndexLayerOutput | None = None
    adequacy: dict[str, Any] = field(default_factory=dict)
    summary: dict[str, Any] = field(default_factory=dict)
    error: str | None = None


def _extract_asset(
    assets: dict[str, Any],
    keys: tuple[str, ...],
    default_scale: float,
    default_offset: float,
    default_nodata: float | int | None,
    crs: str | None,
) -> BandAsset | None:
    for key in keys:
        meta = assets.get(key)
        if not isinstance(meta, dict) or not meta.get("href"):
            continue
        rb = (meta.get("raster:bands") or [{}])
        band_info = rb[0] if isinstance(rb, list) and rb and isinstance(rb[0], dict) else {}
        return BandAsset(
            key=key,
            href=str(meta["href"]),
            scale=float(band_info.get("scale", default_scale)),
            offset=float(band_info.get("offset", default_offset)),
            nodata=band_info.get("nodata", default_nodata),
            gsd=float(meta.get("gsd") or 30.0),
            crs=crs,
        )
    return None


def classify_30m_qa_masks(
    qa: np.ndarray,
    qa_kind: str,
    qa_nodata: float | int | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Extract (cloud, shadow, snow, invalid) masks from HLS Fmask or Landsat QA_PIXEL."""
    finite = np.isfinite(qa)
    qa_int = np.where(finite, np.rint(qa).astype(np.int64), 0)
    invalid = ~finite
    if qa_nodata is not None and np.isfinite(float(qa_nodata)):
        invalid = invalid | (qa == float(qa_nodata))

    if qa_kind == "fmask":
        # HLS Fmask v2.0: bit 1 cloud, bit 2 adj cloud/dilated, bit 3 cloud shadow, bit 4 snow.
        invalid = invalid | (qa_int == 255)
        cloud = ((qa_int & (1 << 1)) != 0) | ((qa_int & (1 << 2)) != 0)
        shadow = (qa_int & (1 << 3)) != 0
        snow = (qa_int & (1 << 4)) != 0
    else:
        # Landsat Collection 2 QA_PIXEL: bit 0 fill, bit 1 dilated, bit 2 cirrus, bit 3 cloud, bit 4 shadow, bit 5 snow.
        invalid = invalid | ((qa_int & (1 << 0)) != 0)
        cloud = ((qa_int & (1 << 1)) != 0) | ((qa_int & (1 << 2)) != 0) | ((qa_int & (1 << 3)) != 0)
        shadow = (qa_int & (1 << 4)) != 0
        snow = (qa_int & (1 << 5)) != 0

    return cloud & ~invalid, shadow & ~invalid, snow & ~invalid, invalid


class PlanetaryComputerOptical30mProvider:
    """Free Planetary Computer STAC + public SAS signer for 30 m HLS & Landsat L2."""

    name = "planetary-computer"

    def __init__(
        self,
        stac_url: str | None = None,
        sas_url: str = "https://planetarycomputer.microsoft.com/api/sas/v1/sign",
        client: httpx.Client | None = None,
    ) -> None:
        self.stac_url = (stac_url or Settings().planetary_computer_stac_url).rstrip("/")
        self.sas_url = sas_url
        self._client = client

    def sign_href(self, href: str) -> str:
        if not href.startswith("http"):
            return href
        own = self._client is None
        client = self._client or httpx.Client(timeout=15.0)
        try:
            resp = client.get(self.sas_url, params={"href": href})
            if resp.status_code == 200:
                return str(resp.json().get("href") or href)
        except httpx.HTTPError:
            pass
        finally:
            if own:
                client.close()
        return href

    def search_scenes(
        self,
        geometry: dict[str, Any],
        start_date: date,
        end_date: date,
        limit: int = 8,
    ) -> list[Optical30mScene]:
        payload = {
            "collections": HLS_LANDSAT_COLLECTIONS,
            "intersects": geometry,
            "datetime": f"{start_date.isoformat()}T00:00:00Z/{end_date.isoformat()}T23:59:59Z",
            "limit": limit,
        }
        own = self._client is None
        client = self._client or httpx.Client(timeout=30.0)
        try:
            resp = client.post(f"{self.stac_url}/search", json=payload)
            if resp.status_code >= 400:
                raise ProviderError("hls_catalog_error", "HLS/Landsat catalog returned an error.")
            features = resp.json().get("features") or []
        except httpx.HTTPError as exc:
            raise ProviderError(
                "hls_unavailable",
                "Planetary Computer 30 m optical catalog could not be reached.",
            ) from exc
        finally:
            if own:
                client.close()

        scenes: list[Optical30mScene] = []
        for feat in features:
            if not isinstance(feat, dict):
                continue
            props = feat.get("properties") or {}
            assets = feat.get("assets") or {}
            collection = str(feat.get("collection") or props.get("collection") or "hls2-s30")
            dt = _parse_datetime(props.get("datetime"))
            if dt is None or not feat.get("id"):
                continue
            epsg = props.get("proj:epsg")
            crs = props.get("proj:code") or (f"EPSG:{epsg}" if isinstance(epsg, int) else None)
            cc = props.get("eo:cloud_cover")

            if collection.startswith("hls"):
                # HLS uses B04 (Red), B8A/B05 (NIR), Fmask (QA).
                nir_keys = ("B05", "B8A", "nir08") if collection == "hls2-l30" else ("B8A", "B05", "nir08")
                red = _extract_asset(assets, ("B04", "red"), 0.0001, 0.0, -9999, crs)
                nir = _extract_asset(assets, nir_keys, 0.0001, 0.0, -9999, crs)
                qa = _extract_asset(assets, ("Fmask", "fmask"), 1.0, 0.0, 255, crs)
                qa_kind = "fmask"
            else:
                red = _extract_asset(assets, ("red", "B4"), 0.0000275, -0.2, 0, crs)
                nir = _extract_asset(assets, ("nir08", "B5"), 0.0000275, -0.2, 0, crs)
                qa = _extract_asset(assets, ("qa_pixel", "QA_PIXEL"), 1.0, 0.0, 1, crs)
                qa_kind = "qa_pixel"

            if not (red and nir and qa):
                continue
            scenes.append(
                Optical30mScene(
                    provider=self.name,
                    collection=collection,
                    scene_id=str(feat["id"]),
                    acquired_at=dt,
                    crs=crs,
                    cloud_cover=float(cc) if cc is not None else None,
                    red_asset=red,
                    nir_asset=nir,
                    qa_asset=qa,
                    qa_kind=qa_kind,
                )
            )

        scenes.sort(key=lambda s: s.acquired_at, reverse=True)
        return scenes


def _process_30m_scene(
    provider: PlanetaryComputerOptical30mProvider,
    scene: Optical30mScene,
    boundary_geojson: dict[str, Any],
) -> IndexLayerOutput | None:
    farm_wgs84 = shape(boundary_geojson)
    red_href = provider.sign_href(scene.red_asset.href)
    nir_href = provider.sign_href(scene.nir_asset.href)
    qa_href = provider.sign_href(scene.qa_asset.href)

    with rasterio.open(red_href) as src:
        dst_crs = src.crs
        res_x = abs(float(src.transform.a)) or 30.0
        res_y = abs(float(src.transform.e)) or 30.0
        to_dst = Transformer.from_crs("EPSG:4326", dst_crs, always_xy=True)
        farm_proj = shapely.transform(
            farm_wgs84, lambda xy: np.column_stack(to_dst.transform(xy[:, 0], xy[:, 1]))
        )
        src_left, src_bottom, src_right, src_top = src.bounds
        farm_box = shapely.box(*farm_proj.bounds)
        if not farm_box.intersects(shapely.box(src_left, src_bottom, src_right, src_top)):
            return None

        minx, miny, maxx, maxy = farm_proj.bounds
        col_start = int(np.floor((minx - src.transform.c) / res_x))
        row_start = int(np.floor((src.transform.f - maxy) / res_y))
        col_end = int(np.ceil((maxx - src.transform.c) / res_x))
        row_end = int(np.ceil((src.transform.f - miny) / res_y))
        dst_width = max(1, col_end - col_start)
        dst_height = max(1, row_end - row_start)
        dst_transform = from_origin(
            src.transform.c + col_start * res_x,
            src.transform.f - row_start * res_y,
            res_x,
            res_y,
        )

    overlap = compute_pixel_overlap(farm_proj, dst_transform, dst_width, dst_height)
    inside = overlap > 0.0
    if not np.any(inside):
        return None

    red_raw, red_s, red_o, red_nd = _read_band_on_grid(
        BandAsset(scene.red_asset.key, red_href, scene.red_asset.scale, scene.red_asset.offset, scene.red_asset.nodata, res_x, dst_crs.to_string()),
        dst_crs, dst_transform, dst_width, dst_height, Resampling.bilinear,
    )
    nir_raw, nir_s, nir_o, nir_nd = _read_band_on_grid(
        BandAsset(scene.nir_asset.key, nir_href, scene.nir_asset.scale, scene.nir_asset.offset, scene.nir_asset.nodata, res_x, dst_crs.to_string()),
        dst_crs, dst_transform, dst_width, dst_height, Resampling.bilinear,
    )
    qa_raw, _, _, qa_nd = _read_band_on_grid(
        BandAsset(scene.qa_asset.key, qa_href, 1.0, 0.0, scene.qa_asset.nodata, res_x, dst_crs.to_string()),
        dst_crs, dst_transform, dst_width, dst_height, Resampling.nearest,
    )

    red, red_bad = calibrate_reflectance(red_raw, scene.red_asset.scale, scene.red_asset.offset, red_nd, red_s, red_o)
    nir, nir_bad = calibrate_reflectance(nir_raw, scene.nir_asset.scale, scene.nir_asset.offset, nir_nd, nir_s, nir_o)
    cloud, shadow, snow, qa_invalid = classify_30m_qa_masks(qa_raw, scene.qa_kind, qa_nd)

    status = np.full((dst_height, dst_width), STATUS_OUTSIDE, dtype=np.int32)
    status[inside] = STATUS_VALID
    status[inside & (red_bad | nir_bad | qa_invalid)] = STATUS_INVALID
    status[inside & snow] = STATUS_SNOW
    status[inside & shadow] = STATUS_SHADOW
    status[inside & cloud] = STATUS_CLOUD

    ndvi = compute_ndvi(nir, red, valid_mask=(status == STATUS_VALID))
    valid_after = (status == STATUS_VALID) & np.isfinite(ndvi)
    status[inside & (status == STATUS_VALID) & ~valid_after] = STATUS_INVALID
    if not np.any(valid_after):
        return None

    return build_index_layer(
        layer_key="optical_30m_ndvi",
        source="hls-landsat",
        label=f"{scene.collection.upper()} NDVI (30 m)",
        values=ndvi,
        status=status,
        overlap=overlap,
        native_resolution_m=round(float(res_x), 2),
        bounds_wgs84=grid_bounds_wgs84(dst_crs, dst_transform, dst_width, dst_height),
        crs=dst_crs.to_string(),
        palette="vegetation",
    )


def evaluate_hls_landsat_30m(
    boundary_geojson: dict[str, Any],
    start_date: date,
    end_date: date,
    provider: PlanetaryComputerOptical30mProvider | None = None,
) -> Optical30mResult:
    """Evaluate 30 m HLS / Landsat cloud backup strictly keeping >=12 pure interior pixels."""
    adequacy = assess_enmap_unmixed_pixels(boundary_geojson, pixel_size_m=30.0)
    if not adequacy["adequate"]:
        return Optical30mResult(
            status="insufficient_pixels",
            adequacy=adequacy,
            summary={
                "source": "hls-landsat",
                "status": "insufficient_pixels",
                "resolution_m": 30.0,
                "reason": "field_too_small_for_30m",
                "adequacy": adequacy,
                "note": (
                    f"Field has only {adequacy['pure_unmixed_pixels']} unmixed 30 m pixel(s) "
                    f"(minimum {MIN_ENMAP_UNMIXED_PIXELS} required before using HLS/Landsat 30 m fallback)."
                ),
            },
        )

    prov = provider or PlanetaryComputerOptical30mProvider()
    try:
        scenes = prov.search_scenes(boundary_geojson, start_date, end_date)
        if not scenes:
            return Optical30mResult(
                status="no_data",
                adequacy=adequacy,
                summary={
                    "source": "hls-landsat",
                    "status": "no_data",
                    "resolution_m": 30.0,
                    "reason": "no_scenes_in_window",
                    "adequacy": adequacy,
                    "note": "No Planetary Computer HLS or Landsat scenes covered this field in the window.",
                },
            )

        for candidate in scenes[:4]:
            layer = _process_30m_scene(prov, candidate, boundary_geojson)
            if layer is not None and float(layer.stats.get("valid_fraction") or 0.0) > 0.0:
                cov = round(float(layer.stats.get("valid_fraction") or 0.0), 4)
                return Optical30mResult(
                    status="ready" if cov >= 0.95 else "partial",
                    scene=candidate,
                    layer=layer,
                    adequacy=adequacy,
                    summary={
                        "source": "hls-landsat",
                        "status": "ready" if cov >= 0.95 else "partial",
                        "provider": candidate.provider,
                        "product": candidate.collection,
                        "scene_id": candidate.scene_id,
                        "observed_at": candidate.acquired_at.isoformat(),
                        "resolution_m": layer.native_resolution_m,
                        "coverage_fraction": cov,
                        "adequacy": adequacy,
                        "note": (
                            f"30 m {candidate.collection.upper()} backup ({candidate.acquired_at.strftime('%Y-%m-%d')}): "
                            f"{round(cov * 100)}% clear across {adequacy['pure_unmixed_pixels']} pure interior 30 m pixel(s)."
                        ),
                    },
                )

        return Optical30mResult(
            status="no_data",
            adequacy=adequacy,
            summary={
                "source": "hls-landsat",
                "status": "no_data",
                "resolution_m": 30.0,
                "reason": "cloud_or_shadow",
                "adequacy": adequacy,
                "note": "Matching 30 m HLS/Landsat passes were obscured by cloud/shadow over this field.",
            },
        )
    except ProviderError as exc:
        return Optical30mResult(
            status="failed",
            adequacy=adequacy,
            summary={"source": "hls-landsat", "status": "failed", "resolution_m": 30.0, "reason": exc.code, "note": exc.message},
            error=exc.message,
        )
    except Exception:
        return Optical30mResult(
            status="failed",
            adequacy=adequacy,
            summary={
                "source": "hls-landsat",
                "status": "failed",
                "resolution_m": 30.0,
                "reason": "hls_processing_error",
                "note": "30 m HLS/Landsat processing failed unexpectedly.",
            },
            error="30 m HLS/Landsat processing failed unexpectedly.",
        )
