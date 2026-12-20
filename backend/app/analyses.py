"""Owner-scoped analysis routes and protected satellite layer delivery (Phases 3 & 4)."""
from __future__ import annotations

import csv
import io
import json
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, Response
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.accounts import User
from app.analysis_service import _upsert_s2_observation, resolve_protected_file, run_analysis
from app.database import connect
from app.farms import owned
from app.geospatial import ALGORITHM_VERSION
from app.models import AnalysisCreate, ExploreSceneSearchRequest, SceneSearchRequest
from app.satellite import EarthSearchProvider, ProviderError

router = APIRouter(tags=["Analyses"])

LayerKey = Literal[
    "visible",
    "ndvi",
    "ndre",
    "ndmi",
    "ndwi",
    "evi",
    "savi",
    "radar_vh_vv",
    "radar_change",
    "optical_30m_ndvi",
]


def _owned_analysis(conn, analysis_id: UUID, user: dict[str, Any]) -> dict[str, Any]:
    row = conn.execute(
        """
        SELECT a.*
        FROM analyses a
        JOIN farms f ON f.id = a.farm_id
        WHERE a.id = %s AND f.owner_id = %s
        """,
        (analysis_id, user["id"]),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Analysis not found.")
    return row


def _fetch_sources(conn, row: dict[str, Any]) -> list[dict[str, Any]]:
    obs_rows = conn.execute(
        """
        SELECT o.provider, o.product, o.scene_id, o.acquired_at, o.native_resolution_m, o.crs, o.cloud_cover, ao.role
        FROM analysis_observations ao
        JOIN observations o ON o.id = ao.observation_id
        WHERE ao.analysis_id = %s
        ORDER BY o.acquired_at DESC
        """,
        (row["id"],),
    ).fetchall()
    if obs_rows:
        return [
            {
                "provider": o["provider"],
                "product": o["product"],
                "scene_id": o["scene_id"],
                "observed_at": o["acquired_at"],
                "native_resolution_m": o["native_resolution_m"],
                "crs": o["crs"],
                "cloud_cover": o["cloud_cover"],
                "reason": "cloud_or_shadow" if o["role"] == "checked_no_data" else o["role"],
            }
            for o in obs_rows
        ]
    return list((row.get("summary") or {}).get("sources") or [])


LAYER_QUALITY_NOTES: dict[str, str] = {
    "ndvi": "10 m native · Clouds, cloud shadows & invalid pixels masked via 20 m SCL.",
    "ndre": "20 m native · Uses B8A + B5 red-edge bands; narrow plots may mix field borders.",
    "ndmi": "20 m native · Canopy water index (B8A/B11); root-zone moisture requires field confirmation.",
    "ndwi": "10 m native · Open surface water signal (B3/B8); dense canopy can mask standing water.",
    "evi": "10 m native · Enhanced vegetation contrast (B8/B4/B2); masked pixels excluded.",
    "savi": "10 m native · Soil-adjusted vegetation index (L=0.5); useful in partial canopy.",
    "radar_vh_vv": "10 m RTC radar · Backscatter ratio reflects structure, roughness and soil moisture (not greenness).",
    "radar_change": "10 m RTC radar · Orbit-matched temporal ΔVH dB; moisture or tillage also shifts values.",
    "optical_30m_ndvi": "30 m native (HLS/Landsat) · Fmask/QA_PIXEL cloud-masked; requires >= 12 pure interior 30 m pixels.",
}


def _fetch_available_layers(conn, row: dict[str, Any]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    summary = row.get("summary") or {}
    sources_status = row.get("sources_status") or {}
    s2_obs_at = (sources_status.get("sentinel-2") or {}).get("observed_at")
    if row.get("ndvi_layer_path"):
        items.append(
            {
                "layer_key": "ndvi",
                "source": "sentinel-2",
                "label": "NDVI · Greenness (10 m)",
                "native_resolution_m": summary.get("resolution_m", 10.0),
                "observed_at": s2_obs_at,
                "coverage_fraction": round(float(row["coverage_fraction"]), 4),
                "quality_note": LAYER_QUALITY_NOTES["ndvi"],
                "image_url": f"/api/analyses/{row['id']}/layers/ndvi.png",
                "grid_url": f"/api/analyses/{row['id']}/grid",
                "bounds_wgs84": summary.get("bounds_wgs84"),
                "stats": {
                    "min": row["ndvi_min"],
                    "max": row["ndvi_max"],
                    "mean": row["ndvi_mean"],
                    "median": row["ndvi_median"],
                    "valid_fraction": round(float(row["coverage_fraction"]), 4),
                },
            }
        )

    extra_rows = conn.execute(
        """
        SELECT layer_key, source, label, native_resolution_m, bounds_wgs84, stats
        FROM analysis_layers
        WHERE analysis_id = %s
        ORDER BY CASE layer_key
            WHEN 'ndre' THEN 1
            WHEN 'ndmi' THEN 2
            WHEN 'ndwi' THEN 3
            WHEN 'evi' THEN 4
            WHEN 'savi' THEN 5
            WHEN 'radar_vh_vv' THEN 6
            WHEN 'radar_change' THEN 7
            WHEN 'optical_30m_ndvi' THEN 8
            ELSE 9
        END
        """,
        (row["id"],),
    ).fetchall()
    for er in extra_rows:
        src_key = er["source"]
        src_obs_at = (sources_status.get(src_key) or {}).get("observed_at") or s2_obs_at
        items.append(
            {
                "layer_key": er["layer_key"],
                "source": src_key,
                "label": er["label"],
                "native_resolution_m": er["native_resolution_m"],
                "observed_at": src_obs_at,
                "coverage_fraction": (er["stats"] or {}).get("valid_fraction"),
                "quality_note": LAYER_QUALITY_NOTES.get(
                    er["layer_key"],
                    f"{er['native_resolution_m']} m measurement; excluded/invalid pixels kept separate.",
                ),
                "image_url": f"/api/analyses/{row['id']}/layers/{er['layer_key']}.png",
                "grid_url": f"/api/analyses/{row['id']}/layers/{er['layer_key']}/grid",
                "bounds_wgs84": er["bounds_wgs84"],
                "stats": er["stats"],
            }
        )
    return items


def _serialize_analysis(conn, row: dict[str, Any], *, reused: bool = False) -> dict[str, Any]:
    summary = row.get("summary") or {}
    sources_status = row.get("sources_status") or {}
    available_layers = _fetch_available_layers(conn, row) if row["state"] in {"ready", "partial"} else []

    contributing_sources: list[str] = []
    excluded_sources: list[dict[str, Any]] = []
    source_keys = ("sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap", "hls-landsat")
    for src_key in source_keys:
        info = sources_status.get(src_key)
        if not isinstance(info, dict):
            continue
        st = info.get("status")
        if st in {"ready", "partial"}:
            contributing_sources.append(src_key)
        else:
            excluded_sources.append(
                {
                    "source": src_key,
                    "status": st or "unavailable",
                    "reason": info.get("reason") or "unavailable",
                    "note": info.get("note") or "Source did not contribute usable pixels to this run.",
                }
            )
    four_source_combined = all(
        (sources_status.get(k) or {}).get("status") in {"ready", "partial"}
        for k in ("sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap")
    )

    layers = None
    if row["state"] in {"ready", "partial"} and (row.get("visible_layer_path") or available_layers):
        layers = {
            "visible_url": (
                f"/api/analyses/{row['id']}/layers/visible.png"
                if row.get("visible_layer_path")
                else None
            ),
            "ndvi_url": (
                f"/api/analyses/{row['id']}/layers/ndvi.png"
                if row.get("ndvi_layer_path")
                else None
            ),
            "grid_url": (
                f"/api/analyses/{row['id']}/grid"
                if row.get("inspection_data_path")
                else (available_layers[0]["grid_url"] if available_layers else None)
            ),
            "bounds_wgs84": summary.get("bounds_wgs84"),
            "resolution_m": summary.get("resolution_m"),
            "crs": summary.get("crs"),
        }

    ndvi_stats = None
    if row.get("ndvi_mean") is not None:
        ndvi_stats = {
            "min": row["ndvi_min"],
            "max": row["ndvi_max"],
            "mean": row["ndvi_mean"],
            "median": row["ndvi_median"],
        }

    return {
        "id": row["id"],
        "farm_id": row["farm_id"],
        "boundary_version": row["boundary_version"],
        "season_id": row["season_id"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "state": row["state"],
        "algorithm_version": row["algorithm_version"],
        "target_scene_id": row.get("target_scene_id") or summary.get("target_scene_id"),
        "reused": reused,
        "coverage_fraction": row["coverage_fraction"],
        "valid_area_m2": row["valid_area_m2"],
        "unknown_area_m2": row["unknown_area_m2"],
        "field_area_m2": row["field_area_m2"],
        "ndvi_stats": ndvi_stats,
        "sources": _fetch_sources(conn, row),
        "sources_status": sources_status,
        "contributing_sources": contributing_sources,
        "excluded_sources": excluded_sources,
        "four_source_combined": four_source_combined,
        "baseline_analysis_id": row.get("baseline_analysis_id"),
        "comparison_summary": row.get("comparison_summary") or {},
        "exclusions": summary.get("exclusions"),
        "layers": layers,
        "available_layers": available_layers,
        "advisory": summary.get("advisory"),
        "error": row.get("error_message"),
        "created_at": row["created_at"],
        "started_at": row["started_at"],
        "completed_at": row["completed_at"],
    }


def _escape_csv_cell(value: Any) -> str:
    """Protect exported spreadsheets from formula injection (=, +, -, @, tab, CR)."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        txt = str(value)
        return f"'{txt}" if txt.startswith(("=", "+", "-", "@")) else txt
    txt = str(value)
    stripped = txt.lstrip()
    if txt.startswith(("=", "+", "-", "@", "\t", "\r")) or stripped.startswith(("=", "+", "-", "@")):
        return "'" + txt
    return txt


def _search_scenes_via_provider(
    geometry: dict[str, Any],
    start_date,
    end_date,
    cloud_cover_max: float,
    limit: int,
):
    provider = EarthSearchProvider()
    try:
        if hasattr(provider, "search_scenes_with_meta"):
            return provider.search_scenes_with_meta(
                geometry=geometry,
                start_date=start_date,
                end_date=end_date,
                max_cloud_cover=cloud_cover_max,
                limit=limit,
            )
        items = provider.search_scenes(
            geometry=geometry,
            start_date=start_date,
            end_date=end_date,
            max_cloud_cover=cloud_cover_max,
            limit=limit,
        )
        return items, {"truncated": False, "limit_reason": None, "pages_fetched": 1, "total_seen": len(items)}
    except ProviderError as exc:
        raise HTTPException(502, exc.message) from exc


@router.post("/api/farms/{farm_id}/scenes/search")
def search_farm_scenes(farm_id: UUID, data: SceneSearchRequest, user: User):
    """Search available Sentinel-2 scenes for a farm boundary without implying farm-level clear coverage."""
    with connect(row_factory=dict_row) as conn:
        farm = owned(conn, farm_id, user)
        if data.season_id is not None:
            season = conn.execute(
                "SELECT id FROM seasons WHERE id = %s AND farm_id = %s",
                (data.season_id, farm_id),
            ).fetchone()
            if not season:
                raise HTTPException(404, "Season not found.")

        b_ver = int(farm["active_boundary_version"])
        boundary = conn.execute(
            "SELECT ST_AsGeoJSON(polygon, 15)::json AS polygon FROM boundaries WHERE farm_id = %s AND version = %s",
            (farm_id, b_ver),
        ).fetchone()
        if not boundary:
            raise HTTPException(404, "Active farm boundary not found.")

        candidates, meta = _search_scenes_via_provider(
            boundary["polygon"],
            data.start_date,
            data.end_date,
            float(data.cloud_cover_max),
            data.limit,
        )

        # Fetch existing analyses on this farm so search results indicate exact-boundary analysis status.
        existing_rows = conn.execute(
            """
            SELECT a.id, a.boundary_version, a.state, a.coverage_fraction, a.target_scene_id,
                   COALESCE(
                       (SELECT array_agg(o.scene_id)
                        FROM analysis_observations ao
                        JOIN observations o ON o.id = ao.observation_id
                        WHERE ao.analysis_id = a.id),
                       ARRAY[]::text[]
                   ) AS linked_scene_ids
            FROM analyses a
            WHERE a.farm_id = %s
            ORDER BY a.created_at DESC
            """,
            (farm_id,),
        ).fetchall()

        scene_index_current: dict[str, dict[str, Any]] = {}
        scene_index_any: dict[str, dict[str, Any]] = {}
        for ar in existing_rows:
            sids = set(ar.get("linked_scene_ids") or [])
            if ar.get("target_scene_id"):
                sids.add(ar["target_scene_id"])
            for sid in sids:
                if sid not in scene_index_any:
                    scene_index_any[sid] = ar
                if int(ar["boundary_version"]) == b_ver and sid not in scene_index_current:
                    scene_index_current[sid] = ar

        items_out: list[dict[str, Any]] = []
        for scene in candidates:
            obs_id = _upsert_s2_observation(conn, scene)
            conn.execute(
                """
                INSERT INTO farm_scene_discoveries (
                    farm_id, boundary_version, observation_id, search_start, search_end
                )
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (farm_id, boundary_version, observation_id) DO UPDATE SET
                    last_seen_at = now(),
                    search_start = LEAST(COALESCE(farm_scene_discoveries.search_start, EXCLUDED.search_start), EXCLUDED.search_start),
                    search_end = GREATEST(COALESCE(farm_scene_discoveries.search_end, EXCLUDED.search_end), EXCLUDED.search_end)
                """,
                (farm_id, b_ver, obs_id, data.start_date, data.end_date),
            )
            match_cur = scene_index_current.get(scene.scene_id)
            match_any = scene_index_any.get(scene.scene_id)
            usable_cov = (
                round(float(match_cur["coverage_fraction"]), 4)
                if match_cur and match_cur["state"] in {"ready", "partial"}
                else None
            )
            items_out.append(
                {
                    "provider": scene.provider,
                    "product": scene.product,
                    "scene_id": scene.scene_id,
                    "acquired_at": scene.acquired_at,
                    "native_resolution_m": scene.native_resolution_m,
                    "crs": scene.crs,
                    "cloud_cover": scene.cloud_cover,
                    "footprint": getattr(scene, "footprint_geojson", None),
                    "analysis_status": match_cur["state"] if match_cur else "not_analysed",
                    "existing_analysis_id": match_cur["id"] if match_cur else (match_any["id"] if match_any else None),
                    "existing_boundary_version": (
                        int(match_cur["boundary_version"])
                        if match_cur
                        else (int(match_any["boundary_version"]) if match_any else None)
                    ),
                    "usable_coverage_fraction": usable_cov,
                }
            )

        return {
            "farm_id": farm_id,
            "boundary_version": b_ver,
            "truncated": bool(meta.get("truncated")),
            "limit_reason": meta.get("limit_reason"),
            "pages_fetched": meta.get("pages_fetched", 1),
            "items": items_out,
        }


@router.get("/api/farms/{farm_id}/imagery-history")
def get_farm_imagery_history(farm_id: UUID, user: User):
    """Return deduplicated discovered scenes separately from completed/attempted farm analyses."""
    with connect(row_factory=dict_row) as conn:
        farm = owned(conn, farm_id, user)
        disc_rows = conn.execute(
            """
            SELECT fsd.boundary_version, fsd.first_discovered_at, fsd.last_seen_at,
                   fsd.search_start, fsd.search_end,
                   o.provider, o.product, o.scene_id, o.acquired_at,
                   o.native_resolution_m, o.crs, o.cloud_cover, o.footprint
            FROM farm_scene_discoveries fsd
            JOIN observations o ON o.id = fsd.observation_id
            WHERE fsd.farm_id = %s
            ORDER BY o.acquired_at DESC, fsd.boundary_version DESC
            LIMIT 100
            """,
            (farm_id,),
        ).fetchall()

        an_rows = conn.execute(
            "SELECT * FROM analyses WHERE farm_id = %s ORDER BY created_at DESC LIMIT 50",
            (farm_id,),
        ).fetchall()

        analyses_out = [_serialize_analysis(conn, r) for r in an_rows]
        by_bver_scene: dict[tuple[int, str], dict[str, Any]] = {}
        for item in analyses_out:
            bver = int(item["boundary_version"])
            sids = {s["scene_id"] for s in item.get("sources") or [] if s.get("scene_id")}
            if item.get("target_scene_id"):
                sids.add(item["target_scene_id"])
            for sid in sids:
                by_bver_scene.setdefault((bver, sid), item)

        discovered_out: list[dict[str, Any]] = []
        for dr in disc_rows:
            matched = by_bver_scene.get((int(dr["boundary_version"]), dr["scene_id"]))
            st = matched["state"] if matched else "not_analysed"
            cov = (
                round(float(matched["coverage_fraction"]), 4)
                if matched and st in {"ready", "partial"}
                else None
            )
            discovered_out.append(
                {
                    "provider": dr["provider"],
                    "product": dr["product"],
                    "scene_id": dr["scene_id"],
                    "acquired_at": dr["acquired_at"],
                    "native_resolution_m": dr["native_resolution_m"],
                    "crs": dr["crs"],
                    "cloud_cover": dr["cloud_cover"],
                    "footprint": dr["footprint"],
                    "boundary_version": int(dr["boundary_version"]),
                    "first_discovered_at": dr["first_discovered_at"],
                    "last_seen_at": dr["last_seen_at"],
                    "analysis_status": st,
                    "analysis_id": matched["id"] if matched else None,
                    "usable_coverage_fraction": cov,
                }
            )

        return {
            "farm_id": farm_id,
            "active_boundary_version": int(farm["active_boundary_version"]),
            "discovered_scenes": discovered_out,
            "analyses": [
                {
                    "id": a["id"],
                    "boundary_version": a["boundary_version"],
                    "season_id": a["season_id"],
                    "start_date": a["start_date"],
                    "end_date": a["end_date"],
                    "state": a["state"],
                    "target_scene_id": a.get("target_scene_id"),
                    "primary_scene_id": (
                        next((s["scene_id"] for s in a.get("sources") or [] if s.get("product") == "sentinel-2-l2a"), None)
                        or a.get("target_scene_id")
                    ),
                    "observed_at": (
                        next((s["observed_at"] for s in a.get("sources") or [] if s.get("observed_at")), None)
                    ),
                    "product": (
                        next((s["product"] for s in a.get("sources") or [] if s.get("product")), "sentinel-2-l2a")
                    ),
                    "usable_coverage_fraction": (
                        round(float(a["coverage_fraction"]), 4)
                        if a["state"] in {"ready", "partial"}
                        else None
                    ),
                    "error": a.get("error"),
                    "created_at": a["created_at"],
                }
                for a in analyses_out
            ],
        }


@router.post("/api/explore/scenes/search")
def explore_temporary_scenes(data: ExploreSceneSearchRequest, user: User):
    """Stateless scene search for an arbitrary unsaved polygon without modifying saved farms or history."""
    _ = user
    candidates, meta = _search_scenes_via_provider(
        data.geometry,
        data.start_date,
        data.end_date,
        float(data.cloud_cover_max),
        data.limit,
    )
    return {
        "truncated": bool(meta.get("truncated")),
        "limit_reason": meta.get("limit_reason"),
        "pages_fetched": meta.get("pages_fetched", 1),
        "items": [
            {
                "provider": s.provider,
                "product": s.product,
                "scene_id": s.scene_id,
                "acquired_at": s.acquired_at,
                "native_resolution_m": s.native_resolution_m,
                "crs": s.crs,
                "cloud_cover": s.cloud_cover,
                "footprint": getattr(s, "footprint_geojson", None),
            }
            for s in candidates
        ],
    }


@router.get("/api/analyses/{analysis_id}/export.csv")
def export_analysis_suggestions_csv(analysis_id: UUID, user: User):
    """Export owner-scoped evidence-backed suggestions and field measurements as formula-safe CSV."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        farm = conn.execute(
            "SELECT id, name FROM farms WHERE id = %s AND owner_id = %s",
            (row["farm_id"], user["id"]),
        ).fetchone()
        if not farm:
            raise HTTPException(404, "Farm not found.")

        sources = _fetch_sources(conn, row)
        primary_src = next(
            (s for s in sources if s.get("product") == "sentinel-2-l2a"),
            sources[0] if sources else {},
        )
        obs_date = (
            primary_src.get("observed_at").strftime("%Y-%m-%d")
            if primary_src.get("observed_at")
            else ""
        )
        source_product = primary_src.get("product") or ""
        scene_id = primary_src.get("scene_id") or row.get("target_scene_id") or ""
        usable_pct = (
            round(float(row["coverage_fraction"]) * 100.0, 1)
            if row["state"] in {"ready", "partial"}
            else ""
        )

        comp = row.get("comparison_summary") or {}
        certainty = comp.get("confidence") or "insufficient"
        limitation_note = "; ".join(comp.get("reasons") or [])
        if not limitation_note and row.get("summary", {}).get("advisory"):
            limitation_note = str(row["summary"]["advisory"])

        zones = conn.execute(
            """
            SELECT id, zone_class, area_m2, evidence
            FROM zones
            WHERE analysis_id = %s AND is_overlay = false
            ORDER BY CASE zone_class
                WHEN 'check_first' THEN 1
                WHEN 'moderate_decline' THEN 2
                WHEN 'watch' THEN 3
                WHEN 'stable' THEN 4
                ELSE 5
            END, area_m2 DESC
            """,
            (analysis_id,),
        ).fetchall()

        zone_ids = [z["id"] for z in zones]
        inspections_by_zone: dict[str, dict[str, Any]] = {}
        latest_analysis_insp: dict[str, Any] | None = None
        insp_rows = conn.execute(
            """
            SELECT id, analysis_id, zone_id, findings, follow_up, recovery_status
            FROM inspections
            WHERE farm_id = %s AND (analysis_id = %s OR (cardinality(%s::uuid[]) > 0 AND zone_id = ANY(%s::uuid[])))
            ORDER BY visited_at DESC, created_at DESC
            """,
            (row["farm_id"], analysis_id, zone_ids, zone_ids),
        ).fetchall()
        for ir in insp_rows:
            if ir.get("zone_id") and str(ir["zone_id"]) not in inspections_by_zone:
                inspections_by_zone[str(ir["zone_id"])] = ir
            if latest_analysis_insp is None:
                latest_analysis_insp = ir

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "farm_name",
                "farm_id",
                "boundary_version",
                "analysis_id",
                "observation_date",
                "source_product",
                "scene_id",
                "usable_coverage_pct",
                "certainty",
                "limitation_note",
                "zone_class",
                "patch_number",
                "patch_area_acres",
                "supporting_measurement",
                "suggested_field_action",
                "inspection_findings",
                "recovery_status",
            ]
        )

        if zones:
            for z in zones:
                ev = z.get("evidence") or {}
                z_insp = inspections_by_zone.get(str(z["id"])) or latest_analysis_insp or {}
                parts = []
                if row.get("ndvi_median") is not None:
                    parts.append(f"Field NDVI median {float(row['ndvi_median']):.2f}")
                if ev.get("delta_ndvi_mean") is not None:
                    base_dt = str(ev.get("baseline_date") or "")[:10]
                    parts.append(f"Patch ΔNDVI {float(ev['delta_ndvi_mean']):+.2f}" + (f" vs {base_dt}" if base_dt else ""))
                if not parts and ev.get("reason"):
                    parts.append(str(ev["reason"]))
                writer.writerow(
                    [
                        _escape_csv_cell(farm["name"]),
                        _escape_csv_cell(str(farm["id"])),
                        _escape_csv_cell(int(row["boundary_version"])),
                        _escape_csv_cell(str(row["id"])),
                        _escape_csv_cell(ev.get("latest_date")[:10] if isinstance(ev.get("latest_date"), str) else obs_date),
                        _escape_csv_cell(source_product),
                        _escape_csv_cell(scene_id),
                        _escape_csv_cell(usable_pct),
                        _escape_csv_cell(ev.get("confidence") or certainty),
                        _escape_csv_cell(ev.get("withheld_reason") or limitation_note),
                        _escape_csv_cell(z["zone_class"]),
                        _escape_csv_cell(ev.get("patch_number") or ""),
                        _escape_csv_cell(round(float(z["area_m2"]) / 4046.8564224, 3)),
                        _escape_csv_cell("; ".join(parts)),
                        _escape_csv_cell(ev.get("next_step") or ""),
                        _escape_csv_cell(z_insp.get("findings") or ""),
                        _escape_csv_cell(z_insp.get("recovery_status") or ""),
                    ]
                )
        else:
            z_insp = latest_analysis_insp or {}
            med_txt = (
                f"Field NDVI median {float(row['ndvi_median']):.2f}"
                if row.get("ndvi_median") is not None
                else "No optical NDVI measurement"
            )
            writer.writerow(
                [
                    _escape_csv_cell(farm["name"]),
                    _escape_csv_cell(str(farm["id"])),
                    _escape_csv_cell(int(row["boundary_version"])),
                    _escape_csv_cell(str(row["id"])),
                    _escape_csv_cell(obs_date),
                    _escape_csv_cell(source_product),
                    _escape_csv_cell(scene_id),
                    _escape_csv_cell(usable_pct),
                    _escape_csv_cell(certainty),
                    _escape_csv_cell(limitation_note),
                    _escape_csv_cell("summary"),
                    "",
                    _escape_csv_cell(round(float(row["field_area_m2"]) / 4046.8564224, 3)),
                    _escape_csv_cell(med_txt),
                    _escape_csv_cell((row.get("summary") or {}).get("advisory") or ""),
                    _escape_csv_cell(z_insp.get("findings") or ""),
                    _escape_csv_cell(z_insp.get("recovery_status") or ""),
                ]
            )

        return Response(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="farm-suggestions-{analysis_id}.csv"'},
        )


@router.post("/api/farms/{farm_id}/analyses", status_code=202)
def create_analysis(
    farm_id: UUID,
    data: AnalysisCreate,
    user: User,
    background_tasks: BackgroundTasks,
    response: Response,
):
    """Queue a Sentinel-2 / multi-source analysis for an owned farm (or reuse an exact selected-scene match)."""
    with connect(row_factory=dict_row) as conn:
        farm = owned(conn, farm_id, user)
        if data.season_id is not None:
            season = conn.execute(
                "SELECT id FROM seasons WHERE id = %s AND farm_id = %s",
                (data.season_id, farm_id),
            ).fetchone()
            if not season:
                raise HTTPException(404, "Season not found.")

        b_ver = int(farm["active_boundary_version"])
        boundary = conn.execute(
            "SELECT area_m2 FROM boundaries WHERE farm_id = %s AND version = %s",
            (farm_id, b_ver),
        ).fetchone()
        field_area_m2 = float(boundary["area_m2"]) if boundary else 0.0

        sel = data.selected_scene
        if sel is not None:
            candidates = conn.execute(
                """
                SELECT a.*
                FROM analyses a
                WHERE a.farm_id = %s
                  AND a.boundary_version = %s
                  AND a.season_id IS NOT DISTINCT FROM %s
                  AND a.algorithm_version = %s
                  AND a.state IN ('queued', 'running', 'ready', 'partial')
                  AND (
                      a.target_scene_id = %s
                      OR EXISTS (
                          SELECT 1
                          FROM analysis_observations ao
                          JOIN observations o ON o.id = ao.observation_id
                          WHERE ao.analysis_id = a.id
                            AND ao.role = 'primary'
                            AND o.provider = %s
                            AND o.product = %s
                            AND o.scene_id = %s
                      )
                  )
                ORDER BY a.created_at DESC
                """,
                (
                    farm_id,
                    b_ver,
                    data.season_id,
                    ALGORITHM_VERSION,
                    sel.scene_id,
                    sel.provider,
                    sel.product,
                    sel.scene_id,
                ),
            ).fetchall()
            for cand in candidates:
                csum = cand.get("summary") or {}
                cand_sources = list(csum.get("include_sources") or ["sentinel-2", "sentinel-1", "resourcesat-2a-liss4", "enmap"])
                cand_hls = bool(csum.get("include_hls_fallback", False))
                if cand_sources == list(data.include_sources) and cand_hls == bool(data.include_hls_fallback):
                    response.status_code = 200
                    return _serialize_analysis(conn, cand, reused=True)

        summary_json: dict[str, Any] = {
            "cloud_cover_max": data.cloud_cover_max,
            "include_sources": data.include_sources,
            "include_hls_fallback": data.include_hls_fallback,
        }
        if sel is not None:
            summary_json["target_scene_id"] = sel.scene_id

        row = conn.execute(
            """
            INSERT INTO analyses (
                farm_id, boundary_version, season_id, start_date, end_date,
                state, algorithm_version, coverage_fraction, valid_area_m2,
                unknown_area_m2, field_area_m2, summary,
                target_provider, target_product, target_scene_id
            )
            VALUES (%s, %s, %s, %s, %s, 'queued', %s, 0.0, 0.0, %s, %s, %s, %s, %s, %s)
            RETURNING *
            """,
            (
                farm_id,
                b_ver,
                data.season_id,
                data.start_date,
                data.end_date,
                ALGORITHM_VERSION,
                field_area_m2,
                field_area_m2,
                Jsonb(summary_json),
                sel.provider if sel else None,
                sel.product if sel else None,
                sel.scene_id if sel else None,
            ),
        ).fetchone()
        result = _serialize_analysis(conn, row, reused=False)

    background_tasks.add_task(run_analysis, row["id"])
    return result


@router.get("/api/farms/{farm_id}/analyses")
def list_farm_analyses(farm_id: UUID, user: User):
    """List past and active analyses for an owned farm, newest first."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        rows = conn.execute(
            "SELECT * FROM analyses WHERE farm_id = %s ORDER BY created_at DESC LIMIT 25",
            (farm_id,),
        ).fetchall()
        return [_serialize_analysis(conn, r) for r in rows]


@router.get("/api/analyses/{analysis_id}")
def get_analysis(analysis_id: UUID, user: User):
    """Return status, coverage, metadata and protected layer references for an owned analysis."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        return _serialize_analysis(conn, row)


@router.get("/api/analyses/{analysis_id}/layers/{layer_name}.png")
def get_analysis_layer(
    analysis_id: UUID,
    layer_name: LayerKey,
    user: User,
):
    """Serve any protected PNG overlay (optical or radar) only to the owning farmer."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        rel_path: str | None = None
        if layer_name == "visible":
            rel_path = row.get("visible_layer_path")
        elif layer_name == "ndvi":
            rel_path = row.get("ndvi_layer_path")
        else:
            layer_row = conn.execute(
                "SELECT png_path FROM analysis_layers WHERE analysis_id = %s AND layer_key = %s",
                (analysis_id, layer_name),
            ).fetchone()
            rel_path = layer_row["png_path"] if layer_row else None

    path = resolve_protected_file(rel_path)
    if not path:
        raise HTTPException(404, "Layer is not available.")
    return Response(content=path.read_bytes(), media_type="image/png")


@router.get("/api/analyses/{analysis_id}/grid")
def get_analysis_grid(analysis_id: UUID, user: User):
    """Serve aligned pixel NDVI and exclusion status values for point inspection."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
    path = resolve_protected_file(row.get("inspection_data_path"))
    if not path:
        raise HTTPException(404, "Inspection data is not available.")
    return json.loads(path.read_text(encoding="utf-8"))


@router.get("/api/analyses/{analysis_id}/layers/{layer_name}/grid")
def get_named_layer_grid(
    analysis_id: UUID,
    layer_name: LayerKey,
    user: User,
):
    """Serve inspection grid values for a specific Phase 4 optical or radar layer."""
    with connect(row_factory=dict_row) as conn:
        row = _owned_analysis(conn, analysis_id, user)
        if layer_name == "ndvi":
            rel_path = row.get("inspection_data_path")
        else:
            layer_row = conn.execute(
                "SELECT grid_path FROM analysis_layers WHERE analysis_id = %s AND layer_key = %s",
                (analysis_id, layer_name),
            ).fetchone()
            rel_path = layer_row["grid_path"] if layer_row else None

    path = resolve_protected_file(rel_path)
    if not path:
        raise HTTPException(404, "Inspection data is not available.")
    return json.loads(path.read_text(encoding="utf-8"))
