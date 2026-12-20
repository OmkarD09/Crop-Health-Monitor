"""Sentinel-1 radar retrieval and geometry/polarisation-matched processing (D02)."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any

import httpx
import numpy as np
from pyproj import Transformer
import rasterio
from rasterio.enums import Resampling
from rasterio.windows import Window, from_bounds, transform as window_transform
import shapely
from shapely.geometry import shape

from app.database import Settings
from app.geospatial import (
    STATUS_INVALID,
    STATUS_OUTSIDE,
    STATUS_VALID,
    IndexLayerOutput,
    _read_band_on_grid,
    build_index_layer,
    compute_pixel_overlap,
    grid_bounds_wgs84,
)
from app.satellite import BandAsset, ProviderError, _parse_datetime


@dataclass(frozen=True)
class RadarScene:
    """Normalized Sentinel-1 RTC acquisition with viewing geometry and polarisation."""

    provider: str
    product: str
    scene_id: str
    acquired_at: datetime
    orbit_state: str | None
    relative_orbit: int | None
    instrument_mode: str | None
    polarizations: tuple[str, ...]
    crs: str | None
    native_resolution_m: float
    vv_href: str
    vh_href: str

    def geometry_key(self) -> tuple[str | None, int | None, str | None]:
        return (self.orbit_state, self.relative_orbit, self.instrument_mode)


@dataclass
class RadarResult:
    """Result of Sentinel-1 radar evaluation kept separate from optical greenness."""

    status: str  # "ready", "no_data", "failed"
    primary_scene: RadarScene | None
    baseline_scene: RadarScene | None
    layers: list[IndexLayerOutput] = field(default_factory=list)
    summary: dict[str, Any] = field(default_factory=dict)
    error: str | None = None


def compute_radar_vh_vv_db(vh: np.ndarray, vv: np.ndarray, valid_mask: np.ndarray | None = None) -> np.ndarray:
    """Compute cross-polarisation ratio 10 * log10(VH / VV) in dB."""
    vh_f = np.asarray(vh, dtype=np.float64)
    vv_f = np.asarray(vv, dtype=np.float64)
    usable = np.isfinite(vh_f) & np.isfinite(vv_f) & (vh_f > 0.0) & (vv_f > 0.0)
    if valid_mask is not None:
        usable = usable & np.asarray(valid_mask, dtype=bool)
    out = np.full(vh_f.shape, np.nan, dtype=np.float64)
    out[usable] = np.clip(10.0 * np.log10(vh_f[usable] / vv_f[usable]), -25.0, 10.0)
    return out


def compute_radar_change_db(
    latest_vh: np.ndarray,
    prior_vh: np.ndarray,
    valid_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Compute temporal backscatter change 10 * log10(latest / prior) in dB."""
    a_f = np.asarray(latest_vh, dtype=np.float64)
    b_f = np.asarray(prior_vh, dtype=np.float64)
    usable = np.isfinite(a_f) & np.isfinite(b_f) & (a_f > 0.0) & (b_f > 0.0)
    if valid_mask is not None:
        usable = usable & np.asarray(valid_mask, dtype=bool)
    out = np.full(a_f.shape, np.nan, dtype=np.float64)
    out[usable] = np.clip(10.0 * np.log10(a_f[usable] / b_f[usable]), -18.0, 18.0)
    return out


def select_compatible_pair(scenes: list[RadarScene]) -> tuple[RadarScene | None, RadarScene | None]:
    """Select newest scene and oldest/earlier scene sharing orbit state, relative orbit and mode."""
    if not scenes:
        return None, None
    ordered = sorted(scenes, key=lambda s: s.acquired_at, reverse=True)
    primary = ordered[0]
    for candidate in ordered[1:]:
        if (
            candidate.geometry_key() == primary.geometry_key()
            and candidate.acquired_at < primary.acquired_at
        ):
            return primary, candidate
    return primary, None


class PlanetaryComputerRadarProvider:
    """Free Sentinel-1 RTC catalog and public SAS signer via Microsoft Planetary Computer."""

    name = "planetary-computer"
    product = "sentinel-1-rtc"

    def __init__(
        self,
        stac_url: str | None = None,
        sas_url: str | None = None,
        client: httpx.Client | None = None,
    ) -> None:
        settings = Settings()
        self.stac_url = (stac_url or settings.planetary_computer_stac_url).rstrip("/")
        self.sas_url = (sas_url or settings.planetary_computer_sas_url).rstrip("/")
        self._client = client

    def search_scenes(
        self,
        geometry: dict[str, Any],
        start_date: date,
        end_date: date,
        limit: int = 20,
    ) -> list[RadarScene]:
        payload = {
            "collections": [self.product],
            "intersects": geometry,
            "datetime": f"{start_date.isoformat()}T00:00:00Z/{end_date.isoformat()}T23:59:59Z",
            "limit": limit,
        }
        own = self._client is None
        client = self._client or httpx.Client(timeout=30.0)
        try:
            try:
                resp = client.post(f"{self.stac_url}/search", json=payload)
            except httpx.HTTPError as exc:
                raise ProviderError("radar_unavailable", "Sentinel-1 catalog could not be reached.") from exc
            if resp.status_code >= 400:
                raise ProviderError("radar_unavailable", "Sentinel-1 catalog returned an error.")
            data = resp.json()
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError("radar_bad_response", "Sentinel-1 catalog returned unreadable data.") from exc
        finally:
            if own:
                client.close()

        scenes: list[RadarScene] = []
        seen: set[str] = set()
        for feat in data.get("features") or []:
            if not isinstance(feat, dict):
                continue
            sid = feat.get("id")
            if not sid or sid in seen:
                continue
            seen.add(sid)
            props = feat.get("properties") or {}
            assets = feat.get("assets") or {}
            vv = (assets.get("vv") or {}).get("href")
            vh = (assets.get("vh") or {}).get("href")
            if not vv or not vh:
                continue
            pols = tuple(str(p) for p in (props.get("sar:polarizations") or ["VV", "VH"]))
            epsg = props.get("proj:epsg")
            scenes.append(
                RadarScene(
                    provider=self.name,
                    product=self.product,
                    scene_id=str(sid),
                    acquired_at=_parse_datetime(props.get("datetime")),
                    orbit_state=props.get("sat:orbit_state"),
                    relative_orbit=int(props["sat:relative_orbit"]) if props.get("sat:relative_orbit") is not None else None,
                    instrument_mode=props.get("sar:instrument_mode"),
                    polarizations=pols,
                    crs=f"EPSG:{epsg}" if isinstance(epsg, int) else None,
                    native_resolution_m=10.0,
                    vv_href=str(vv),
                    vh_href=str(vh),
                )
            )
        return sorted(scenes, key=lambda s: s.acquired_at, reverse=True)

    def sign_href(self, href: str) -> str:
        if href.startswith("/") or "://" not in href or href.startswith("file://"):
            return href
        own = self._client is None
        client = self._client or httpx.Client(timeout=20.0)
        try:
            resp = client.get(self.sas_url, params={"href": href})
            if resp.status_code >= 400:
                raise ProviderError("radar_unavailable", "Could not obtain temporary access for Sentinel-1 raster.")
            signed = resp.json().get("href")
            if not signed:
                raise ProviderError("radar_bad_response", "Sentinel-1 SAS signer omitted signed URL.")
            return str(signed)
        except ProviderError:
            raise
        except httpx.HTTPError as exc:
            raise ProviderError("radar_unavailable", "Sentinel-1 SAS signer could not be reached.") from exc
        finally:
            if own:
                client.close()


def _read_radar_pair(
    provider: PlanetaryComputerRadarProvider,
    primary: RadarScene,
    baseline: RadarScene | None,
    boundary_geojson: dict[str, Any],
    total_candidates: int = 1,
) -> tuple[list[IndexLayerOutput], dict[str, Any]]:
    farm_wgs84 = shape(boundary_geojson)
    vv_primary_href = provider.sign_href(primary.vv_href)
    vh_primary_href = provider.sign_href(primary.vh_href)

    with rasterio.open(vv_primary_href) as ref_src:
        if ref_src.crs is None:
            raise ProviderError("radar_bad_response", "Sentinel-1 raster omitted CRS.")
        dst_crs = ref_src.crs
        to_utm = Transformer.from_crs("EPSG:4326", dst_crs, always_xy=True)
        farm_proj = shapely.transform(
            farm_wgs84, lambda xy: np.column_stack(to_utm.transform(xy[:, 0], xy[:, 1]))
        )
        minx, miny, maxx, maxy = farm_proj.bounds
        pad = max(abs(ref_src.transform.a), abs(ref_src.transform.e))
        raw_win = from_bounds(minx - pad, miny - pad, maxx + pad, maxy + pad, transform=ref_src.transform)
        col_off = max(0, int(np.floor(raw_win.col_off)))
        row_off = max(0, int(np.floor(raw_win.row_off)))
        col_end = min(ref_src.width, int(np.ceil(raw_win.col_off + raw_win.width)))
        row_end = min(ref_src.height, int(np.ceil(raw_win.row_off + raw_win.height)))
        if col_end <= col_off or row_end <= row_off:
            return [], {"reason": "no_overlap"}
        width, height = col_end - col_off, row_end - row_off
        win = Window(col_off, row_off, width, height)
        dst_transform = window_transform(win, ref_src.transform)
        vv_raw = ref_src.read(1, window=win).astype(np.float64)
        vv_nodata = ref_src.nodata

    vh_raw, _, _, vh_nodata = _read_band_on_grid(
        BandAsset("vh", vh_primary_href, scale=1.0, offset=0.0, nodata=vv_nodata),
        dst_crs,
        dst_transform,
        width,
        height,
        Resampling.bilinear,
    )
    vh_raw = vh_raw.astype(np.float64)

    overlap = compute_pixel_overlap(farm_proj, dst_transform, width, height)
    inside = overlap > 0.0
    if not np.any(inside):
        return [], {"reason": "no_overlap"}

    bad_primary = ~np.isfinite(vv_raw) | ~np.isfinite(vh_raw) | (vv_raw <= 0.0) | (vh_raw <= 0.0)
    if vv_nodata is not None:
        bad_primary = bad_primary | (vv_raw == float(vv_nodata))
    if vh_nodata is not None:
        bad_primary = bad_primary | (vh_raw == float(vh_nodata))

    status = np.full((height, width), STATUS_OUTSIDE, dtype=np.int32)
    status[inside] = STATUS_VALID
    status[inside & bad_primary] = STATUS_INVALID

    bounds = grid_bounds_wgs84(dst_crs, dst_transform, width, height)
    res_m = float(abs(dst_transform.a))
    crs_str = dst_crs.to_string()

    layers: list[IndexLayerOutput] = [
        build_index_layer(
            layer_key="radar_vh_vv",
            source="sentinel-1",
            label="Sentinel-1 VH/VV · Radar structure (10 m)",
            values=compute_radar_vh_vv_db(vh_raw, vv_raw, valid_mask=(status == STATUS_VALID)),
            status=status,
            overlap=overlap,
            native_resolution_m=res_m,
            bounds_wgs84=bounds,
            crs=crs_str,
            palette="radar",
        )
    ]

    pair_note = (
        "Single usable Sentinel-1 pass in this window; temporal ΔVH requires a second orbit-matched pass."
        if total_candidates <= 1
        else (
            "Found multiple Sentinel-1 passes, but they had mismatched orbit/viewing geometry relative to "
            "the newest pass—temporal ΔVH withheld to avoid false geometry shifts."
        )
    )
    if baseline is not None:
        vh_base_href = provider.sign_href(baseline.vh_href)
        vh_base, _, _, base_nodata = _read_band_on_grid(
            BandAsset("vh", vh_base_href, scale=1.0, offset=0.0, nodata=vv_nodata),
            dst_crs,
            dst_transform,
            width,
            height,
            Resampling.bilinear,
        )
        vh_base = vh_base.astype(np.float64)
        bad_pair = bad_primary | ~np.isfinite(vh_base) | (vh_base <= 0.0)
        if base_nodata is not None:
            bad_pair = bad_pair | (vh_base == float(base_nodata))
        status_pair = np.full((height, width), STATUS_OUTSIDE, dtype=np.int32)
        status_pair[inside] = STATUS_VALID
        status_pair[inside & bad_pair] = STATUS_INVALID
        layers.append(
            build_index_layer(
                layer_key="radar_change",
                source="sentinel-1",
                label="Sentinel-1 ΔVH dB · Geometry-matched change (10 m)",
                values=compute_radar_change_db(vh_raw, vh_base, valid_mask=(status_pair == STATUS_VALID)),
                status=status_pair,
                overlap=overlap,
                native_resolution_m=res_m,
                bounds_wgs84=bounds,
                crs=crs_str,
                palette="radar",
            )
        )
        pair_note = (
            f"Compared {primary.acquired_at.strftime('%Y-%m-%d')} against {baseline.acquired_at.strftime('%Y-%m-%d')} "
            f"({primary.orbit_state or 'orbit'} #{primary.relative_orbit or '?'}, {primary.instrument_mode or 'IW'}). "
            "Radar reflects moisture, roughness and structure separately from optical greenness."
        )

    return layers, {
        "orbit_state": primary.orbit_state,
        "relative_orbit": primary.relative_orbit,
        "instrument_mode": primary.instrument_mode,
        "polarizations": list(primary.polarizations),
        "pair_note": pair_note,
    }


def evaluate_sentinel1(
    boundary_geojson: dict[str, Any],
    start_date: date,
    end_date: date,
    provider: PlanetaryComputerRadarProvider | None = None,
) -> RadarResult:
    """Evaluate Sentinel-1 radar observations independently of optical imagery."""
    rad = provider or PlanetaryComputerRadarProvider()
    try:
        scenes = rad.search_scenes(boundary_geojson, start_date, end_date)
        if not scenes:
            return RadarResult(
                status="no_data",
                primary_scene=None,
                baseline_scene=None,
                summary={
                    "status": "no_data",
                    "resolution_m": 10.0,
                    "reason": "no_scenes_in_window",
                    "note": "No Sentinel-1 RTC acquisition covered this field in the selected window.",
                },
            )
        primary, baseline = select_compatible_pair(scenes)
        assert primary is not None
        layers, pair_meta = _read_radar_pair(rad, primary, baseline, boundary_geojson, total_candidates=len(scenes))
        if not layers:
            return RadarResult(
                status="no_data",
                primary_scene=primary,
                baseline_scene=baseline,
                summary={
                    "status": "no_data",
                    "resolution_m": 10.0,
                    "reason": pair_meta.get("reason", "no_valid_pixels"),
                    "note": "Sentinel-1 footprint did not cover valid field pixels.",
                },
            )
        return RadarResult(
            status="ready",
            primary_scene=primary,
            baseline_scene=baseline,
            layers=layers,
            summary={
                "status": "ready",
                "provider": primary.provider,
                "product": primary.product,
                "scene_id": primary.scene_id,
                "observed_at": primary.acquired_at.isoformat(),
                "baseline_scene_id": baseline.scene_id if baseline else None,
                "baseline_observed_at": baseline.acquired_at.isoformat() if baseline else None,
                "resolution_m": 10.0,
                **pair_meta,
            },
        )
    except ProviderError as exc:
        return RadarResult(
            status="failed",
            primary_scene=None,
            baseline_scene=None,
            summary={"status": "failed", "resolution_m": 10.0, "reason": exc.code, "note": exc.message},
            error=exc.message,
        )
    except Exception:
        return RadarResult(
            status="failed",
            primary_scene=None,
            baseline_scene=None,
            summary={
                "status": "failed",
                "resolution_m": 10.0,
                "reason": "radar_processing_error",
                "note": "Sentinel-1 processing failed unexpectedly.",
            },
            error="Sentinel-1 processing failed unexpectedly.",
        )
