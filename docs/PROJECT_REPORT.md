# Crop Health Monitor — Project Report (Phases 0–10)

- **Date:** 18 December 2026
- **Candidate Status:** **Research prototype** (`effectiveness_claims_open = true`, ₹0 additional external spend)
- **Repository:** `Crop Health Monitor` (`CropMonitor` remains separate)

## 1. Objective & Problem Statement

Smallholder farmers often inspect entire fields uniformly because optical satellite charts either omit cloud gaps, hide native resolutions, or rely on technical vegetation index acronyms (`NDVI`, `NDRE`, `VH/VV`). Crop Health Monitor focuses on one question:

> **“Where should I walk first, and what should I look for?”**

## 2. System Capabilities Delivered (Phases 1–10)

| Phase | Delivered Scope | Key Verification |
|---|---|---|
| 0–1 | Local setup, FastAPI `/api/health` (`200`/`503`), React `/status` recovery, initial farm/boundary migrations, `.\start.ps1`/`.\stop.ps1` | Clean copy startup & DB outage `200 → 503 → 200` |
| 2 | Scrypt + CSRF/Origin auth, PostGIS geodesic area checks, invalid/crossing polygon rejection, boundary versioning, multi-season tracking | 17 backend tests & `verify_phase2.py` |
| 3 | Free Earth Search Sentinel-2 L2A STAC search, single calibration application, nearest-neighbour 20 m `SCL` cloud/shadow masking, partial-pixel area reconciliation, **Visible / Compare / Inspect** UI | Live Earth Search scene `S2C_43QDB_20261209_0_L2A` & `verify_phase3.py` |
| 4 | Multi-index optical (`NDVI`, `NDRE` 20 m, `NDMI` 20 m, `NDWI`, `EVI`, `SAVI`), Planetary Computer Sentinel-1 RTC radar (`VH/VV`, `ΔVH` separate from greenness), explicit `blocked`/`insufficient_pixels` checks for Bhoonidhi LISS-IV & DLR EnMAP | Live S2 + S1 runs & `verify_phase4.py` |
| 5 | Transparent rule baseline (`50%` coverage minimum, `3–45d` age window, boundary/season match, source-ablation), clipped disconnected priority zones, separate `possible_water` overlay, farmer visits (`ON DELETE SET NULL`) & independent `recovery_status` | Source-ablation unit checks & `verify_phase5.py` |
| 6 | Benchmarked K-Means (`k=4`) & Isolation Forest vs Phase 5 rules (`M01`), deterministic EN/MR/HI grounded assistant + optional local Ollama check rejecting ungrounded claims (`M02`), XGBoost deferral gate (`>= 5` farms, `25` visits, `2` seasons) (`M03`) | `verify_phase6.py` |
| 7 | Open-Meteo observed/forecast integration (`2`-decimal rounded centroid privacy, `~11 km` grid attribution, 60-min DB cache, offline fallback), bounded local checks with visible downtime gaps, `UNIQUE (farm_id, dedup_key)` alerts, unified alert/visit/recovery timeline | `verify_phase7.py` |
| 8 | Connected 5-tab farmer UX (`Home`, `My Farm`, `Alerts`, `Ask AI`, `Profile`), PostgreSQL-persisted EN/MR/HI & accessibility toggles (`large_text`, `read_aloud`, `alerts_enabled`), keyboard tabs, colour-independent symbols, `>= 44px` touch targets, `> 14d` stale notices & speech fallback transcripts | `verify_phase8.py` (`1366×1000` & `390×844`) |
| 9 | Consent-enforced `V01` sampling (`flagged_patch` vs `typical_patch`), strict `evaluation`/`training` split isolation, `unknown` exclusion from metrics, laptop telemetry, and [VALIDATION_REPORT.md](VALIDATION_REPORT.md) | 36 backend tests, `scripts/run_v02_benchmark.py` & `verify_phase9.py` |
| 10 | Documented `.env.example`, updated [SETUP.md](SETUP.md), redacted sample dataset ([samples/redacted_demo.json](../samples/redacted_demo.json)), offline interactive demo ([scripts/run_offline_demo.py](../scripts/run_offline_demo.py)), architecture diagram, report & slide deck | `test_phase10.py` & `scripts/run_offline_demo.py --smoke-check` |

## 3. View & Provenance Labels (`H02`)

To keep engineering claims strictly separated from prototypes and archived datasets:

1. **Live Production-Style Local Views:** `FarmApp.tsx`, `HomeView.tsx`, `InspectionZones.tsx`, `SatelliteAnalysis.tsx`, `WeatherMonitoring.tsx`, `AiEvaluation.tsx`, `ProfileView.tsx`, and `/status` executing real SQL/PostGIS & raster logic against live DB state.
2. **Offline Redacted Demo Fixture:** `samples/redacted_demo.json` + `scripts/run_offline_demo.py` (synthetic corners `[75.0, 19.0]`–`[75.002, 19.002]`, synthetic GeoTIFF rasters, mock Open-Meteo values). Zero private coordinates or real farmer names.
3. **Archived Research Preview:** Standalone `Field comparison.html` using NASA/JPL AVIRIS hyperspectral data from Salinas Valley (interaction study only; no live field labels).
4. **Illustrative Design Prototypes:** Figma concept wireframes (3-acre cotton design placeholder replaced in live app by measured database values or empty states).

## 4. Measured Laptop Footprint & Costs

- **Additional external spend:** ₹0 (free open-access STAC & Open-Meteo APIs, Docker Postgres/PostGIS, CPU NumPy/SciPy/Rasterio).
- **Measured worker footprint (`scripts/run_v02_benchmark.py`):** `116.14 MB` RSS (`~2.55 MB` traced heap), `1.24 ms` DB ping, `8.65 ms` PostGIS query, `0.60 ms` optical index pass, `5.64 ms` K-Means, `427.90 ms` Isolation Forest across `16` CPU cores, **no GPU required**.

## 5. Open Limitations & Next Field Milestone

- External farmer trial sample size is **`0`**; agronomic precision, recall, false-alarm rates, and native-speaker 10-second comprehension timing await consenting field trials (detailed in [VALIDATION_REPORT.md](VALIDATION_REPORT.md)).
- Resourcesat-2A LISS-IV and EnMAP downloads stay explicitly `blocked` unless institutional credentials are supplied.
- Second-machine verification (`F04`) and recorded presenter demo video capture (`H02` MP4) remain team execution steps using the published [SETUP.md](SETUP.md) and [DEMO_SCRIPT.md](DEMO_SCRIPT.md).
