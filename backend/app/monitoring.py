"""Alert deduplication, bounded monitoring checks, downtime tracking and timeline (W02-W03)."""
from __future__ import annotations

from datetime import datetime, timezone
import threading
from typing import Any
from uuid import UUID

import httpx
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.database import Settings, connect
from app.satellite import EarthSearchProvider
from app.weather import get_farm_weather

SEVERITY_BY_EVENT = {
    "check_first": "high",
    "moderate_decline": "medium",
    "watch": "low",
    "radar_change": "low",
}

EVENT_TITLES = {
    "check_first": "Priority field check suggested",
    "moderate_decline": "Moderate greenness decline detected",
    "watch": "Watch area flagged",
    "radar_change": "Radar backscatter shift noted",
}

EVENT_TITLES_I18N = {
    "en": EVENT_TITLES,
    "mr": {
        "check_first": "प्राधान्य शेत तपासणी सुचवली आहे",
        "moderate_decline": "हिरवेपणात मध्यम घट आढळली",
        "watch": "लक्ष ठेवण्याचा भाग नोंदवला आहे",
        "radar_change": "रडार संकेत बदल नोंदवला आहे",
    },
    "hi": {
        "check_first": "प्राथमिकता खेत जांच सुझाई गई है",
        "moderate_decline": "हरियाली में मध्यम कमी दर्ज हुई",
        "watch": "निगरानी क्षेत्र चिह्नित किया गया",
        "radar_change": "रडार संकेत में बदलाव दिखा",
    },
}

RECOVERY_STATUS_I18N = {
    "mr": {
        "pending_recheck": "पुढील प्रतिमेची प्रतीक्षा",
        "improving": "सुधारणा दिसत आहे",
        "stable": "स्थिर स्थिती",
        "worsening": "घसरण वाढली आहे",
        "inconclusive": "अनिश्चित निष्कर्ष",
    },
    "hi": {
        "pending_recheck": "अगली छवि की प्रतीक्षा",
        "improving": "सुधार दिख रहा है",
        "stable": "स्थिर स्थिति",
        "worsening": "गिरावट बढ़ी है",
        "inconclusive": "अनिर्णित स्थिति",
    },
}


def _localize_alert(alert: dict[str, Any], lang: str) -> tuple[str, str]:
    """Render alert title & plain-language guidance preserving date, area and uncertainty."""
    if lang not in {"mr", "hi"}:
        return alert["title"], alert["message"]

    ev_type = alert.get("event_type", "check_first")
    title = EVENT_TITLES_I18N[lang].get(ev_type, alert["title"])
    acres_val = float(alert.get("affected_area_m2") or 0.0) / 4046.8564224
    obs = alert.get("observed_at")
    obs_str = obs.strftime("%Y-%m-%d") if obs else "latest"
    if lang == "mr":
        msg = (
            f"{obs_str} रोजी {acres_val:.2f} एकर भागात बदल नोंदवला आहे. "
            "ही रोग किंवा कमतरतेची खात्रीशीर तपासणी नाही — प्रत्यक्ष शेतात जाऊन पाने, मातीची ओलावा आणि पाणीपुरवठा तपासा."
        )
    else:
        msg = (
            f"{obs_str} को {acres_val:.2f} एकड़ हिस्से में बदलाव दर्ज हुआ है। "
            "यह किसी रोग या कमी की पक्की पुष्टि नहीं है — खेत में जाकर पत्तियाँ, मिट्टी की नमी और पानी की प्रत्यक्ष जांच करें।"
        )
    return title, msg


def generate_alerts_for_analysis(conn, analysis_id: UUID) -> list[dict[str, Any]]:
    """Create or deduplicate alerts for an analysis using (farm_id, scene_id, event_type, version)."""
    analysis = conn.execute(
        """
        SELECT a.id, a.farm_id, a.algorithm_version, a.state, a.comparison_summary,
               (SELECT o.scene_id FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                ORDER BY o.acquired_at DESC LIMIT 1) AS s2_scene_id,
               (SELECT o.acquired_at FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                ORDER BY o.acquired_at DESC LIMIT 1) AS s2_observed_at
        FROM analyses a
        WHERE a.id = %s
        """,
        (analysis_id,),
    ).fetchone()
    if not analysis or analysis["state"] not in {"ready", "partial"}:
        return []

    comp = analysis.get("comparison_summary") or {}
    if comp.get("withhold_all"):
        return []

    zone_rows = conn.execute(
        """
        SELECT zone_class, count(*) AS patch_count, sum(area_m2) AS total_area_m2
        FROM zones
        WHERE analysis_id = %s
          AND is_overlay = false
          AND zone_class IN ('check_first', 'moderate_decline', 'watch')
        GROUP BY zone_class
        """,
        (analysis_id,),
    ).fetchall()

    scene_ref = analysis.get("s2_scene_id") or f"analysis:{analysis_id}"
    obs_at = analysis.get("s2_observed_at")
    algo = analysis["algorithm_version"]

    persisted: list[dict[str, Any]] = []
    for zr in zone_rows:
        event_type = zr["zone_class"]
        area_m2 = float(zr["total_area_m2"] or 0.0)
        patches = int(zr["patch_count"] or 0)
        if area_m2 <= 0 or patches <= 0:
            continue

        dedup_key = f"{scene_ref}:{event_type}:{algo}"
        acres_val = area_m2 / 4046.8564224
        obs_str = obs_at.strftime("%Y-%m-%d") if obs_at else "latest pass"
        msg = (
            f"{patches} patch(es) covering {acres_val:.2f} acres flagged on {obs_str}. "
            "Check leaves, soil moisture and water supply before concluding a cause."
        )

        row = conn.execute(
            """
            INSERT INTO alerts (
                farm_id, analysis_id, scene_id, algorithm_version,
                event_type, dedup_key, severity, title, message,
                affected_area_m2, observed_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (farm_id, dedup_key) DO UPDATE SET
                analysis_id = EXCLUDED.analysis_id,
                affected_area_m2 = EXCLUDED.affected_area_m2,
                message = EXCLUDED.message,
                updated_at = now()
            RETURNING id, event_type, dedup_key, severity, title, message,
                      affected_area_m2, observed_at, acknowledged, created_at, updated_at,
                      (xmax = 0) AS is_new
            """,
            (
                analysis["farm_id"],
                analysis_id,
                analysis.get("s2_scene_id"),
                algo,
                event_type,
                dedup_key,
                SEVERITY_BY_EVENT[event_type],
                EVENT_TITLES[event_type],
                msg,
                area_m2,
                obs_at,
            ),
        ).fetchone()
        persisted.append(row)

    return persisted


def get_monitoring_status(conn, farm_id: UUID) -> dict[str, Any]:
    """Summarize last successful check, visible downtime periods and recent checks."""
    checks = conn.execute(
        """
        SELECT id, checked_at, status, weather_ok, satellite_ok, new_alerts_count, downtime_reason, details
        FROM monitoring_checks
        WHERE farm_id = %s
        ORDER BY checked_at DESC
        LIMIT 20
        """,
        (farm_id,),
    ).fetchall()

    last_ok = conn.execute(
        """
        SELECT checked_at
        FROM monitoring_checks
        WHERE farm_id = %s AND status = 'ok'
        ORDER BY checked_at DESC
        LIMIT 1
        """,
        (farm_id,),
    ).fetchone()

    latest = checks[0] if checks else None
    downtime_active = bool(latest and latest["status"] in {"degraded", "offline"})
    offline_gaps = [
        {
            "checked_at": c["checked_at"].isoformat(),
            "status": c["status"],
            "reason": c["downtime_reason"] or "Service check failed",
        }
        for c in checks
        if c["status"] != "ok"
    ]

    return {
        "farm_id": str(farm_id),
        "last_successful_check": last_ok["checked_at"].isoformat() if last_ok else None,
        "latest_check": (
            {
                "checked_at": latest["checked_at"].isoformat(),
                "status": latest["status"],
                "weather_ok": latest["weather_ok"],
                "satellite_ok": latest["satellite_ok"],
                "new_alerts_count": latest["new_alerts_count"],
                "downtime_reason": latest["downtime_reason"],
            }
            if latest
            else None
        ),
        "downtime_active": downtime_active,
        "offline_gaps": offline_gaps[:5],
    }


def run_monitoring_check(
    conn,
    farm_id: UUID,
    *,
    weather_client: httpx.Client | None = None,
    check_satellite_catalog: bool = True,
    satellite_provider: EarthSearchProvider | None = None,
) -> dict[str, Any]:
    """Execute one bounded monitoring check: refresh weather, deduplicate alerts and log downtime."""
    weather_res = get_farm_weather(conn, farm_id, force_refresh=True, client=weather_client)
    weather_ok = weather_res["status"] == "available"

    satellite_ok = True
    sat_note = "Catalog check skipped"
    if check_satellite_catalog:
        boundary = conn.execute(
            """
            SELECT ST_AsGeoJSON(b.polygon, 15)::json AS polygon
            FROM farms f
            JOIN boundaries b ON b.farm_id = f.id AND b.version = f.active_boundary_version
            WHERE f.id = %s
            """,
            (farm_id,),
        ).fetchone()
        if boundary:
            prov = satellite_provider or EarthSearchProvider(max_retries=1)
            today = datetime.now(timezone.utc).date()
            try:
                scenes = prov.search_scenes(
                    geometry=boundary["polygon"],
                    start_date=today,
                    end_date=today,
                    limit=3,
                )
                satellite_ok = True
                sat_note = f"Catalog reachable ({len(scenes)} scene(s) today)."
            except Exception as exc:
                satellite_ok = False
                sat_note = str(exc) or "Satellite catalog unavailable."

    # Deduplicate alerts for any ready/partial analyses on this farm.
    ready_analyses = conn.execute(
        "SELECT id FROM analyses WHERE farm_id = %s AND state IN ('ready', 'partial') ORDER BY created_at DESC LIMIT 10",
        (farm_id,),
    ).fetchall()
    new_alerts = 0
    for row in ready_analyses:
        created = generate_alerts_for_analysis(conn, row["id"])
        new_alerts += sum(1 for a in created if a.get("is_new"))

    if weather_ok and satellite_ok:
        status = "ok"
        downtime_reason = None
    elif weather_ok or satellite_ok:
        status = "degraded"
        downtime_reason = weather_res.get("error") if not weather_ok else sat_note
    else:
        status = "offline"
        downtime_reason = "Both weather and satellite catalog checks were unreachable."

    conn.execute(
        """
        INSERT INTO monitoring_checks (
            farm_id, checked_at, status, weather_ok, satellite_ok, new_alerts_count, downtime_reason, details
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            farm_id,
            datetime.now(timezone.utc),
            status,
            weather_ok,
            satellite_ok,
            new_alerts,
            downtime_reason,
            Jsonb({"weather_status": weather_res["status"], "satellite_note": sat_note}),
        ),
    )

    return {
        "monitoring": get_monitoring_status(conn, farm_id),
        "weather": weather_res,
    }


def build_farm_timeline(conn, farm_id: UUID, lang: str = "en") -> dict[str, Any]:
    """Return alerts, farmer visits and subsequent measurements/recovery as separate timeline events."""
    alerts = conn.execute(
        """
        SELECT id, analysis_id, scene_id, algorithm_version, event_type,
               severity, title, message, affected_area_m2, observed_at,
               acknowledged, created_at
        FROM alerts
        WHERE farm_id = %s
        ORDER BY COALESCE(observed_at, created_at) DESC
        """,
        (farm_id,),
    ).fetchall()

    visits = conn.execute(
        """
        SELECT id, analysis_id, zone_id, visited_at, patch_label,
               findings, condition_tag, follow_up, recovery_status, recovery_recorded_at
        FROM inspections
        WHERE farm_id = %s
        ORDER BY visited_at DESC
        """,
        (farm_id,),
    ).fetchall()

    observations = conn.execute(
        """
        SELECT a.id AS analysis_id, a.state, a.coverage_fraction, a.ndvi_median, a.boundary_version,
               (SELECT o.acquired_at FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                ORDER BY o.acquired_at DESC LIMIT 1) AS observed_at,
               (SELECT o.scene_id FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                ORDER BY o.acquired_at DESC LIMIT 1) AS scene_id
        FROM analyses a
        WHERE a.farm_id = %s AND a.state IN ('ready', 'partial')
        ORDER BY a.created_at DESC
        LIMIT 20
        """,
        (farm_id,),
    ).fetchall()

    localized_alerts: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    for al in alerts:
        title, message = _localize_alert(al, lang)
        localized_alerts.append({**al, "title": title, "message": message})
        ev_at = al["observed_at"] or al["created_at"]
        events.append(
            {
                "id": f"alert-{al['id']}",
                "raw_id": str(al["id"]),
                "kind": "alert",
                "event_at": ev_at.isoformat(),
                "severity": al["severity"],
                "title": title,
                "detail": message,
                "scene_id": al["scene_id"],
                "affected_area_m2": round(float(al["affected_area_m2"]), 2),
                "acknowledged": al["acknowledged"],
            }
        )

    for v in visits:
        patch_name = v["patch_label"] or ("संपूर्ण शेत" if lang == "mr" else "पूरा खेत" if lang == "hi" else "Whole field")
        visit_title = (
            f"शेत पाहणी पूर्ण · {patch_name}"
            if lang == "mr"
            else f"खेत निरीक्षण पूर्ण · {patch_name}"
            if lang == "hi"
            else f"Completed field visit · {patch_name}"
        )
        events.append(
            {
                "id": f"visit-{v['id']}",
                "raw_id": str(v["id"]),
                "kind": "visit",
                "event_at": v["visited_at"].isoformat(),
                "title": visit_title,
                "detail": v["findings"],
                "condition_tag": v["condition_tag"],
                "follow_up": v["follow_up"],
                "recovery_status": v["recovery_status"],
            }
        )
        if v.get("recovery_recorded_at") and v["recovery_status"] != "pending_recheck":
            visit_day = v["visited_at"].strftime("%Y-%m-%d")
            if lang in {"mr", "hi"}:
                st_label = RECOVERY_STATUS_I18N[lang].get(v["recovery_status"], v["recovery_status"])
                rec_title = f"पुढील मोजमाप स्थिती: {st_label}" if lang == "mr" else f"अगली माप स्थिति: {st_label}"
                rec_detail = (
                    f"{patch_name} साठी नोंदवलेली पुढील स्थिती ({visit_day} च्या मूळ पाहणीपासून स्वतंत्र)."
                    if lang == "mr"
                    else f"{patch_name} के लिए अनुवर्ती स्थिति दर्ज ({visit_day} की मूल जांच से अलग)।"
                )
            else:
                rec_title = f"Measured recovery status: {v['recovery_status']}"
                rec_detail = (
                    f"Follow-up status recorded for {v['patch_label'] or 'field visit'} "
                    f"(separate from original visit on {visit_day})."
                )
            events.append(
                {
                    "id": f"recovery-{v['id']}",
                    "raw_id": str(v["id"]),
                    "kind": "recovery",
                    "event_at": v["recovery_recorded_at"].isoformat(),
                    "title": rec_title,
                    "detail": rec_detail,
                    "recovery_status": v["recovery_status"],
                }
            )

    for obs in observations:
        if not obs.get("observed_at"):
            continue
        cov_pct = round(float(obs["coverage_fraction"]) * 100)
        if lang == "mr":
            obs_title = f"उपग्रह मोजमाप ({cov_pct}% स्वच्छ)"
            obs_detail = f"सीमा आवृत्ती v{obs['boundary_version']} वर नोंदवलेले मोजमाप."
        elif lang == "hi":
            obs_title = f"उपग्रह माप ({cov_pct}% साफ दृश्य)"
            obs_detail = f"सीमा संस्करण v{obs['boundary_version']} पर दर्ज माप।"
        else:
            ndvi_txt = f"median NDVI {obs['ndvi_median']:.2f}" if obs.get("ndvi_median") is not None else "radar measurement"
            obs_title = f"Satellite measurement ({cov_pct}% clear)"
            obs_detail = f"Recorded {ndvi_txt} on boundary v{obs['boundary_version']}."
        events.append(
            {
                "id": f"obs-{obs['analysis_id']}",
                "raw_id": str(obs["analysis_id"]),
                "kind": "measurement",
                "event_at": obs["observed_at"].isoformat(),
                "title": obs_title,
                "detail": obs_detail,
                "scene_id": obs["scene_id"],
            }
        )

    events.sort(key=lambda e: e["event_at"], reverse=True)
    return {
        "farm_id": str(farm_id),
        "alerts": localized_alerts,
        "events": events,
    }


def start_monitoring_loop(stop_event: threading.Event) -> threading.Thread | None:
    """Optional bounded background monitoring thread (disabled when MONITOR_INTERVAL_SECONDS=0)."""
    interval = Settings().monitor_interval_seconds
    if interval <= 0:
        return None

    def _worker():
        while not stop_event.wait(interval):
            try:
                with connect(row_factory=dict_row) as conn:
                    farm_ids = [r["id"] for r in conn.execute("SELECT id FROM farms ORDER BY id LIMIT 10").fetchall()]
                for fid in farm_ids[:2]:  # bounded batch per cycle
                    if stop_event.is_set():
                        break
                    with connect(row_factory=dict_row) as conn:
                        run_monitoring_check(conn, fid)
            except Exception:
                pass

    thread = threading.Thread(target=_worker, name="chm-monitor", daemon=True)
    thread.start()
    return thread
