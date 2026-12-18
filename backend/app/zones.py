"""Phase 5 rule baseline, non-overlapping priority zones and area reconciliation (Z01-Z02)."""
from __future__ import annotations

from datetime import datetime
import json
from typing import Any
from uuid import UUID

import numpy as np
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
import rasterio
from rasterio.enums import Resampling
from rasterio.features import shapes
from rasterio.transform import from_bounds
from rasterio.warp import reproject
from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.ops import unary_union

from app.analysis_service import resolve_protected_file
from app.geospatial import STATUS_VALID

# Documented Z01 rule thresholds
MIN_COVERAGE_FRACTION = 0.50
LOW_CONFIDENCE_COVERAGE_FRACTION = 0.65
MIN_COMPARISON_GAP_DAYS = 3
MAX_OBSERVATION_AGE_DAYS = 45
MAX_SOURCE_CONFLICT_DAYS = 14

CODE_TO_CLASS = {
    1: "check_first",
    2: "moderate_decline",
    3: "watch",
    4: "stable",
    5: "insufficient_data",
}

CLASS_LABELS = {
    "check_first": "Check first",
    "moderate_decline": "Moderate decline",
    "watch": "Watch",
    "stable": "Stable",
    "insufficient_data": "Insufficient data",
    "possible_water": "Possible surface water",
}

NEXT_STEPS = {
    "check_first": (
        "Walk to this patch first and compare 5-10 plants with a nearby green patch. "
        "Check lower leaves, stems, soil moisture at 5 cm depth, and irrigation flow."
    ),
    "moderate_decline": (
        "Inspect this area during your field walk and note whether plants show wilting, "
        "yellowing, uneven height, or soil and weed differences."
    ),
    "watch": (
        "Check this spot on your next routine walk. Current readings show a mild drop "
        "or lower certainty that needs a ground check or another clear pass."
    ),
    "stable": (
        "Vegetation readings stayed steady compared with the earlier date. "
        "No urgent spot check needed here."
    ),
    "insufficient_data": (
        "Clouds, shadows, missing pixels or rule limits prevented a reliable comparison here. "
        "Wait for the next clear pass before drawing conclusions."
    ),
    "possible_water": (
        "Surface water indicator is elevated here. Check for standing water, "
        "low-lying drainage pooling, or recent irrigation."
    ),
}


def _extract_polygons(geom) -> list[Polygon]:
    if geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [geom] if geom.area > 0 else []
    if isinstance(geom, MultiPolygon):
        return [g for g in geom.geoms if g.area > 0]
    if hasattr(geom, "geoms"):
        out: list[Polygon] = []
        for g in geom.geoms:
            out.extend(_extract_polygons(g))
        return out
    return []


def _to_multipolygon(polys: list[Polygon]) -> MultiPolygon | None:
    valid = [p for p in polys if p.is_valid and p.area > 0]
    if not valid:
        return None
    merged = unary_union(valid)
    extracted = _extract_polygons(merged)
    if not extracted:
        return None
    return MultiPolygon(extracted)


def _align_grid(
    src_values: np.ndarray,
    src_status: np.ndarray,
    src_bounds: list[list[float]],
    dst_width: int,
    dst_height: int,
    dst_bounds: list[list[float]],
) -> tuple[np.ndarray, np.ndarray]:
    """Align a baseline grid onto the target analysis grid if extents or shape differ."""
    if (
        src_values.shape == (dst_height, dst_width)
        and np.allclose(src_bounds, dst_bounds, atol=1e-7)
    ):
        return src_values, src_status

    src_transform = from_bounds(
        src_bounds[0][1], src_bounds[0][0], src_bounds[1][1], src_bounds[1][0],
        src_values.shape[1], src_values.shape[0],
    )
    dst_transform = from_bounds(
        dst_bounds[0][1], dst_bounds[0][0], dst_bounds[1][1], dst_bounds[1][0],
        dst_width, dst_height,
    )

    dst_values = np.full((dst_height, dst_width), np.nan, dtype=np.float64)
    dst_status = np.zeros((dst_height, dst_width), dtype=np.int32)

    reproject(
        source=src_values.astype(np.float64),
        destination=dst_values,
        src_transform=src_transform,
        src_crs="EPSG:4326",
        dst_transform=dst_transform,
        dst_crs="EPSG:4326",
        src_nodata=np.nan,
        dst_nodata=np.nan,
        resampling=Resampling.bilinear,
    )
    reproject(
        source=src_status.astype(np.int32),
        destination=dst_status,
        src_transform=src_transform,
        src_crs="EPSG:4326",
        dst_transform=dst_transform,
        dst_crs="EPSG:4326",
        resampling=Resampling.nearest,
    )
    return dst_values, dst_status


def _load_grid_arrays(grid_path: str | None) -> tuple[dict[str, Any], np.ndarray, np.ndarray] | None:
    resolved = resolve_protected_file(grid_path)
    if not resolved:
        return None
    data = json.loads(resolved.read_text(encoding="utf-8"))
    w, h = int(data["width"]), int(data["height"])
    vals_raw = data.get("values") or data.get("ndvi") or []
    vals = np.array([np.nan if v is None else float(v) for v in vals_raw], dtype=np.float64).reshape((h, w))
    st = np.array(data["status"], dtype=np.int32).reshape((h, w))
    return data, vals, st


def find_compatible_baseline(conn, analysis: dict[str, Any]) -> dict[str, Any] | None:
    """Find the most recent earlier ready/partial analysis matching farm, boundary version and season."""
    rows = conn.execute(
        """
        SELECT a.*,
               (SELECT o.acquired_at FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                ORDER BY o.acquired_at DESC LIMIT 1) AS s2_observed_at
        FROM analyses a
        WHERE a.farm_id = %s
          AND a.id <> %s
          AND a.boundary_version = %s
          AND a.state IN ('ready', 'partial')
          AND a.inspection_data_path IS NOT NULL
          AND (%s::uuid IS NULL OR a.season_id IS NULL OR a.season_id = %s::uuid)
        ORDER BY a.end_date DESC, a.created_at DESC
        """,
        (
            analysis["farm_id"],
            analysis["id"],
            analysis["boundary_version"],
            analysis["season_id"],
            analysis["season_id"],
        ),
    ).fetchall()
    return rows[0] if rows else None


def evaluate_rule_context(
    *,
    latest_obs_at: datetime | None,
    baseline_obs_at: datetime | None,
    latest_coverage: float,
    baseline_coverage: float,
    same_boundary: bool,
    same_season: bool,
    radar_obs_at: datetime | None = None,
    radar_change_median: float | None = None,
    exclude_sources: set[str] | None = None,
) -> dict[str, Any]:
    """Apply transparent Z01 rules to determine usable evidence, certainty and alert withholding."""
    excluded = set(exclude_sources or set())
    optical_available = "sentinel-2" not in excluded and latest_obs_at is not None and baseline_obs_at is not None
    radar_available = "sentinel-1" not in excluded and radar_obs_at is not None

    independent_sources: list[str] = []
    if optical_available:
        independent_sources.append("sentinel-2")
    if radar_available:
        independent_sources.append("sentinel-1")

    withhold_all = False
    downgrade_high_priority = False
    reasons: list[str] = []

    if not optical_available:
        withhold_all = True
        if "sentinel-2" in excluded:
            reasons.append(
                "Sentinel-2 optical source was excluded; radar or single-date data alone cannot establish vegetation decline."
            )
        else:
            reasons.append(
                "Two comparable Sentinel-2 dates on the same field boundary are required before flagging decline patches."
            )

    gap_days: int | None = None
    if latest_obs_at and baseline_obs_at:
        gap_days = (latest_obs_at.date() - baseline_obs_at.date()).days
        if gap_days < MIN_COMPARISON_GAP_DAYS:
            withhold_all = True
            reasons.append(
                f"Observation dates are only {gap_days} day(s) apart (minimum {MIN_COMPARISON_GAP_DAYS} days needed)."
            )
        elif gap_days > MAX_OBSERVATION_AGE_DAYS:
            downgrade_high_priority = True
            reasons.append(
                f"Baseline observation is {gap_days} days old (over {MAX_OBSERVATION_AGE_DAYS}-day limit); priority downgraded to watch."
            )

    if not same_boundary:
        withhold_all = True
        reasons.append("Boundary versions differ between observations; re-analyse on the same outline.")

    if not same_season:
        downgrade_high_priority = True
        reasons.append("Observations span different crop seasons; priority downgraded.")

    if optical_available and (latest_coverage < MIN_COVERAGE_FRACTION or baseline_coverage < MIN_COVERAGE_FRACTION):
        withhold_all = True
        reasons.append(
            f"Clear coverage ({round(min(latest_coverage, baseline_coverage) * 100)}%) is below the {round(MIN_COVERAGE_FRACTION * 100)}% minimum."
        )
    elif optical_available and (
        latest_coverage < LOW_CONFIDENCE_COVERAGE_FRACTION
        or baseline_coverage < LOW_CONFIDENCE_COVERAGE_FRACTION
    ):
        downgrade_high_priority = True
        reasons.append(
            f"Coverage is partial ({round(min(latest_coverage, baseline_coverage) * 100)}%); high-priority alerts downgraded to watch."
        )

    radar_note = "optical_only"
    if radar_available and latest_obs_at and radar_obs_at:
        conflict_days = abs((latest_obs_at.date() - radar_obs_at.date()).days)
        if conflict_days > MAX_SOURCE_CONFLICT_DAYS:
            radar_note = "radar_stale_date_conflict"
            reasons.append(
                f"Sentinel-1 radar date differs by {conflict_days} days from optical (>{MAX_SOURCE_CONFLICT_DAYS}d); radar excluded from confirmation."
            )
        elif radar_change_median is not None:
            radar_note = "radar_checked"

    confidence = "insufficient" if withhold_all else ("moderate" if (downgrade_high_priority or len(independent_sources) < 2) else "high")
    return {
        "optical_available": optical_available,
        "radar_available": radar_available,
        "independent_sources": independent_sources,
        "correlated_indices_note": "NDVI, NDMI, NDWI, EVI and SAVI share Sentinel-2 optical inputs and do not count as independent confirmations.",
        "withhold_all": withhold_all,
        "downgrade_high_priority": downgrade_high_priority,
        "confidence": confidence,
        "gap_days": gap_days,
        "radar_note": radar_note,
        "reasons": reasons,
    }


def build_zones_for_analysis(
    conn,
    analysis_id: UUID,
    *,
    baseline_analysis_id: UUID | None = None,
    exclude_sources: set[str] | None = None,
) -> dict[str, Any]:
    """Generate and persist non-overlapping clipped priority zones and water overlay for an analysis."""
    latest = conn.execute(
        """
        SELECT a.*,
               ST_AsGeoJSON(b.polygon, 15)::json AS polygon_geojson,
               b.area_m2 AS boundary_area_m2,
               (SELECT o.acquired_at FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                ORDER BY o.acquired_at DESC LIMIT 1) AS s2_observed_at,
               (SELECT o.acquired_at FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-1-rtc'
                ORDER BY o.acquired_at DESC LIMIT 1) AS s1_observed_at
        FROM analyses a
        JOIN boundaries b ON b.farm_id = a.farm_id AND b.version = a.boundary_version
        WHERE a.id = %s
        """,
        (analysis_id,),
    ).fetchone()
    if not latest:
        raise ValueError("Analysis not found.")

    baseline = None
    if baseline_analysis_id is not None:
        baseline = conn.execute(
            """
            SELECT a.*,
                   (SELECT o.acquired_at FROM analysis_observations ao
                    JOIN observations o ON o.id = ao.observation_id
                    WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                    ORDER BY o.acquired_at DESC LIMIT 1) AS s2_observed_at
            FROM analyses a
            WHERE a.id = %s AND a.farm_id = %s
            """,
            (baseline_analysis_id, latest["farm_id"]),
        ).fetchone()
    else:
        baseline = find_compatible_baseline(conn, latest)

    # Optional moisture / water / radar layers attached to the latest analysis.
    extra_rows = conn.execute(
        "SELECT layer_key, grid_path, stats FROM analysis_layers WHERE analysis_id = %s",
        (analysis_id,),
    ).fetchall()
    extra_by_key = {r["layer_key"]: r for r in extra_rows}

    radar_change_median = None
    if "radar_change" in extra_by_key:
        radar_change_median = (extra_by_key["radar_change"].get("stats") or {}).get("median")

    latest_loaded = _load_grid_arrays(latest.get("inspection_data_path"))
    baseline_loaded = _load_grid_arrays(baseline.get("inspection_data_path")) if baseline else None

    rule_ctx = evaluate_rule_context(
        latest_obs_at=latest.get("s2_observed_at"),
        baseline_obs_at=baseline.get("s2_observed_at") if baseline else None,
        latest_coverage=float(latest.get("coverage_fraction") or 0.0),
        baseline_coverage=float(baseline.get("coverage_fraction") or 0.0) if baseline else 0.0,
        same_boundary=(baseline["boundary_version"] == latest["boundary_version"]) if baseline else False,
        same_season=(
            baseline["season_id"] == latest["season_id"]
            if (baseline and baseline["season_id"] and latest["season_id"])
            else True
        ),
        radar_obs_at=latest.get("s1_observed_at"),
        radar_change_median=radar_change_median,
        exclude_sources=exclude_sources,
    )

    farm_poly = shape(latest["polygon_geojson"])
    field_area_m2 = float(latest["boundary_area_m2"])
    conn.execute("DELETE FROM zones WHERE analysis_id = %s", (analysis_id,))

    # If optical comparison cannot run (withheld or missing optical/grid), classify whole field as insufficient_data.
    if rule_ctx["withhold_all"] or latest_loaded is None or baseline_loaded is None:
        mp = _to_multipolygon(_extract_polygons(farm_poly))
        if mp is not None:
            evidence = {
                "sources": rule_ctx["independent_sources"],
                "latest_date": latest["s2_observed_at"].isoformat() if latest.get("s2_observed_at") else None,
                "baseline_date": baseline["s2_observed_at"].isoformat() if (baseline and baseline.get("s2_observed_at")) else None,
                "confidence": "insufficient",
                "withheld_reason": " ".join(rule_ctx["reasons"]) or "Insufficient compatible evidence.",
                "reason": " ".join(rule_ctx["reasons"]) or "Insufficient compatible evidence.",
                "next_step": NEXT_STEPS["insufficient_data"],
            }
            conn.execute(
                """
                INSERT INTO zones (analysis_id, zone_class, is_overlay, geometry, area_m2, evidence)
                VALUES (
                    %s, 'insufficient_data', false,
                    ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)),
                    ST_Area(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography),
                    %s
                )
                """,
                (analysis_id, json.dumps(mapping(mp)), json.dumps(mapping(mp)), Jsonb(evidence)),
            )
        comp_summary = {
            **rule_ctx,
            "baseline_analysis_id": str(baseline["id"]) if baseline else None,
            "field_area_m2": round(field_area_m2, 2),
            "zone_totals_m2": {"insufficient_data": round(field_area_m2, 2)},
            "reconciled_total_m2": round(field_area_m2, 2),
        }
        conn.execute(
            "UPDATE analyses SET baseline_analysis_id = %s, comparison_summary = %s WHERE id = %s",
            (baseline["id"] if baseline else None, Jsonb(comp_summary), analysis_id),
        )
        return comp_summary

    latest_meta, ndvi_latest, status_latest = latest_loaded
    base_meta, ndvi_base_raw, status_base_raw = baseline_loaded
    h, w = ndvi_latest.shape
    bounds = latest_meta["bounds_wgs84"]

    ndvi_base, status_base = _align_grid(
        ndvi_base_raw, status_base_raw, base_meta["bounds_wgs84"], w, h, bounds
    )

    ndwi_arr = None
    if "ndwi" in extra_by_key and "sentinel-2" not in (exclude_sources or set()):
        ndwi_loaded = _load_grid_arrays(extra_by_key["ndwi"].get("grid_path"))
        if ndwi_loaded is not None:
            ndwi_arr, _ = _align_grid(
                ndwi_loaded[1], ndwi_loaded[2], ndwi_loaded[0]["bounds_wgs84"], w, h, bounds
            )

    ndmi_delta = None
    if "ndmi" in extra_by_key and baseline is not None and "sentinel-2" not in (exclude_sources or set()):
        base_ndmi_row = conn.execute(
            "SELECT grid_path FROM analysis_layers WHERE analysis_id = %s AND layer_key = 'ndmi'",
            (baseline["id"],),
        ).fetchone()
        if base_ndmi_row:
            ndmi_l = _load_grid_arrays(extra_by_key["ndmi"].get("grid_path"))
            ndmi_b = _load_grid_arrays(base_ndmi_row.get("grid_path"))
            if ndmi_l is not None and ndmi_b is not None:
                l_al, _ = _align_grid(ndmi_l[1], ndmi_l[2], ndmi_l[0]["bounds_wgs84"], w, h, bounds)
                b_al, _ = _align_grid(ndmi_b[1], ndmi_b[2], ndmi_b[0]["bounds_wgs84"], w, h, bounds)
                ndmi_delta = l_al - b_al

    both_valid = (
        (status_latest == STATUS_VALID)
        & (status_base == STATUS_VALID)
        & np.isfinite(ndvi_latest)
        & np.isfinite(ndvi_base)
    )
    delta = np.where(both_valid, ndvi_latest - ndvi_base, np.nan)

    # Classify every pixel into 1..5 non-overlapping classes.
    class_grid = np.full((h, w), 5, dtype=np.int32)  # default insufficient_data
    class_grid[both_valid] = 4  # stable
    class_grid[both_valid & ((delta <= -0.05) | ((ndvi_latest < 0.30) & (delta <= -0.02)))] = 3  # watch
    class_grid[both_valid & (delta <= -0.10)] = 2  # moderate_decline

    severe = delta <= -0.18
    if ndmi_delta is not None:
        severe = severe | ((delta <= -0.12) & np.isfinite(ndmi_delta) & (ndmi_delta <= -0.08))
    severe = severe | ((delta <= -0.12) & (ndvi_latest < 0.25))

    if rule_ctx["downgrade_high_priority"]:
        # Downgrade check_first / moderate_decline when certainty is reduced.
        class_grid[both_valid & severe] = 3
        class_grid[both_valid & (delta <= -0.10)] = 3
    else:
        class_grid[both_valid & severe] = 1  # check_first

    transform = from_bounds(bounds[0][1], bounds[0][0], bounds[1][1], bounds[1][0], w, h)

    # Group clipped polygons per class.
    class_polys: dict[str, list[Polygon]] = {c: [] for c in CODE_TO_CLASS.values()}
    for geom_dict, val in shapes(class_grid, connectivity=8, transform=transform):
        cls_name = CODE_TO_CLASS.get(int(val))
        if not cls_name:
            continue
        clipped = shape(geom_dict).intersection(farm_poly)
        class_polys[cls_name].extend(_extract_polygons(clipped))

    # Guarantee total coverage equals farm_poly by folding any floating-point edge sliver into insufficient_data.
    all_covered = [p for plist in class_polys.values() for p in plist]
    if all_covered:
        leftover = farm_poly.difference(unary_union(all_covered))
        class_polys["insufficient_data"].extend(_extract_polygons(leftover))
    else:
        class_polys["insufficient_data"].extend(_extract_polygons(farm_poly))

    # Build individual patch rows for actionable classes and merged MultiPolygon rows for stable/insufficient.
    rows_to_insert: list[tuple[str, bool, MultiPolygon, dict[str, Any]]] = []
    delta_valid = delta[both_valid]
    mean_delta_all = round(float(np.mean(delta_valid)), 4) if delta_valid.size else None

    for cls_name in ("check_first", "moderate_decline", "watch"):
        polys = sorted(class_polys[cls_name], key=lambda p: p.area, reverse=True)
        if len(polys) > 20:
            merged_tail = _to_multipolygon(polys[19:])
            head = [MultiPolygon([p]) for p in polys[:19]]
            patch_geoms = head + ([merged_tail] if merged_tail else [])
        else:
            patch_geoms = [MultiPolygon([p]) for p in polys]

        for idx, mp in enumerate(patch_geoms, start=1):
            mask = rasterio.features.geometry_mask([mapping(mp)], out_shape=(h, w), transform=transform, invert=True)
            pm = mask & both_valid
            patch_delta = round(float(np.mean(delta[pm])), 4) if np.any(pm) else mean_delta_all
            patch_latest = round(float(np.mean(ndvi_latest[pm])), 4) if np.any(pm) else None
            patch_base = round(float(np.mean(ndvi_base[pm])), 4) if np.any(pm) else None
            reason_parts = []
            if patch_delta is not None:
                reason_parts.append(f"NDVI changed by {patch_delta:+.2f} (from {patch_base:.2f} to {patch_latest:.2f})")
            if rule_ctx["reasons"]:
                reason_parts.extend(rule_ctx["reasons"])
            rows_to_insert.append(
                (
                    cls_name,
                    False,
                    mp,
                    {
                        "patch_number": idx,
                        "sources": rule_ctx["independent_sources"],
                        "latest_date": latest["s2_observed_at"].isoformat() if latest.get("s2_observed_at") else None,
                        "baseline_date": baseline["s2_observed_at"].isoformat() if baseline.get("s2_observed_at") else None,
                        "delta_ndvi_mean": patch_delta,
                        "ndvi_latest_mean": patch_latest,
                        "ndvi_baseline_mean": patch_base,
                        "radar_delta_db": radar_change_median if rule_ctx["radar_available"] else None,
                        "confidence": rule_ctx["confidence"],
                        "withheld_reason": "; ".join(rule_ctx["reasons"]) if rule_ctx["downgrade_high_priority"] else None,
                        "reason": "; ".join(reason_parts) or CLASS_LABELS[cls_name],
                        "next_step": NEXT_STEPS[cls_name],
                    },
                )
            )

    for cls_name in ("stable", "insufficient_data"):
        mp = _to_multipolygon(class_polys[cls_name])
        if mp is not None:
            rows_to_insert.append(
                (
                    cls_name,
                    False,
                    mp,
                    {
                        "sources": rule_ctx["independent_sources"],
                        "latest_date": latest["s2_observed_at"].isoformat() if latest.get("s2_observed_at") else None,
                        "baseline_date": baseline["s2_observed_at"].isoformat() if baseline.get("s2_observed_at") else None,
                        "confidence": rule_ctx["confidence"],
                        "reason": (
                            "; ".join(rule_ctx["reasons"])
                            if (cls_name == "insufficient_data" and rule_ctx["reasons"])
                            else CLASS_LABELS[cls_name]
                        ),
                        "next_step": NEXT_STEPS[cls_name],
                    },
                )
            )

    # Separate possible_water overlay (NEVER included in priority zone area totals).
    if ndwi_arr is not None:
        water_mask = ((status_latest == STATUS_VALID) & np.isfinite(ndwi_arr) & (ndwi_arr >= 0.10)).astype(np.int32)
        water_polys: list[Polygon] = []
        for geom_dict, val in shapes(water_mask, mask=(water_mask == 1), connectivity=8, transform=transform):
            if int(val) == 1:
                water_polys.extend(_extract_polygons(shape(geom_dict).intersection(farm_poly)))
        water_mp = _to_multipolygon(water_polys)
        if water_mp is not None:
            rows_to_insert.append(
                (
                    "possible_water",
                    True,
                    water_mp,
                    {
                        "sources": ["sentinel-2-ndwi"],
                        "latest_date": latest["s2_observed_at"].isoformat() if latest.get("s2_observed_at") else None,
                        "confidence": "moderate",
                        "reason": "Elevated open-water NDWI (>= 0.10); tracked separately so area is never double-counted.",
                        "next_step": NEXT_STEPS["possible_water"],
                    },
                )
            )

    zone_totals: dict[str, float] = {}
    reconciled_total = 0.0
    water_overlay_area = 0.0
    for cls_name, is_overlay, mp, ev in rows_to_insert:
        gj = json.dumps(mapping(mp))
        inserted = conn.execute(
            """
            INSERT INTO zones (analysis_id, zone_class, is_overlay, geometry, area_m2, evidence)
            VALUES (
                %s, %s, %s,
                ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)),
                ST_Area(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography),
                %s
            )
            RETURNING area_m2
            """,
            (analysis_id, cls_name, is_overlay, gj, gj, Jsonb(ev)),
        ).fetchone()
        area_val = float(inserted["area_m2"])
        if is_overlay:
            water_overlay_area += area_val
        else:
            zone_totals[cls_name] = round(zone_totals.get(cls_name, 0.0) + area_val, 2)
            reconciled_total += area_val

    comp_summary = {
        **rule_ctx,
        "baseline_analysis_id": str(baseline["id"]),
        "latest_date": latest["s2_observed_at"].isoformat() if latest.get("s2_observed_at") else None,
        "baseline_date": baseline["s2_observed_at"].isoformat() if baseline.get("s2_observed_at") else None,
        "field_area_m2": round(field_area_m2, 2),
        "zone_totals_m2": zone_totals,
        "reconciled_total_m2": round(reconciled_total, 2),
        "water_overlay_m2": round(water_overlay_area, 2),
        "reconciliation_diff_m2": round(abs(reconciled_total - field_area_m2), 2),
    }
    conn.execute(
        "UPDATE analyses SET baseline_analysis_id = %s, comparison_summary = %s WHERE id = %s",
        (baseline["id"], Jsonb(comp_summary), analysis_id),
    )
    return comp_summary
