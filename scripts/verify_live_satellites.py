"""Live unmocked check across Sentinel-2 (Earth Search), Sentinel-1 (Planetary Computer), Bhoonidhi & DLR EnMAP."""
from __future__ import annotations

from datetime import date, timedelta
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))

from app.geospatial import process_scene_for_farm  # noqa: E402
from app.providers_extra import evaluate_enmap, evaluate_resourcesat_liss4  # noqa: E402
from app.radar import evaluate_sentinel1  # noqa: E402
from app.satellite import EarthSearchProvider  # noqa: E402

PUBLIC_TEST_BOUNDARY = {
    "type": "Polygon",
    "coordinates": [[[75.0, 19.0], [75.002, 19.0], [75.002, 19.002], [75.0, 19.002], [75.0, 19.0]]],
}


def main():
    end = date(2026, 12, 18)
    start = end - timedelta(days=45)
    report: dict[str, object] = {
        "window": f"{start.isoformat()} to {end.isoformat()}",
        "footprint": "Synthetic 11.52 ac polygon near 19.00N, 75.00E",
    }

    # 1) Sentinel-2 live Earth Search STAC + COG raster processing
    try:
        s2_prov = EarthSearchProvider()
        scenes = s2_prov.search_scenes(geometry=PUBLIC_TEST_BOUNDARY, start_date=start, end_date=end, max_cloud_cover=80)
        s2_out: dict[str, object] = {"candidates_found": len(scenes)}
        for sc in scenes[:4]:
            res = process_scene_for_farm(sc, PUBLIC_TEST_BOUNDARY, 46620.0)
            if res and res.coverage_fraction > 0:
                s2_out["verified_scene_id"] = sc.scene_id
                s2_out["observed_at"] = sc.acquired_at.isoformat()
                s2_out["coverage_fraction"] = round(res.coverage_fraction, 4)
                s2_out["ndvi_median"] = res.ndvi_median
                s2_out["layers"] = ["visible", "ndvi", *(l.layer_key for l in res.extra_layers)]
                break
        report["sentinel_2"] = s2_out
    except Exception as exc:
        report["sentinel_2"] = {"status": "failed", "error": str(exc)}

    # 2) Sentinel-1 live Planetary Computer STAC + SAS signing + radar layer processing
    s1_res = evaluate_sentinel1(PUBLIC_TEST_BOUNDARY, start, end)
    report["sentinel_1"] = {
        "status": s1_res.status,
        "summary": s1_res.summary,
        "layers_generated": [l.layer_key for l in s1_res.layers],
    }

    # 3) ISRO Resourcesat-2A LISS-IV honest status check
    report["resourcesat_2a_liss4"] = evaluate_resourcesat_liss4(PUBLIC_TEST_BOUNDARY, start, end)

    # 4) DLR EnMAP archive STAC + 30 m pixel check + honest credential status
    report["enmap"] = evaluate_enmap(PUBLIC_TEST_BOUNDARY, start, end)

    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
