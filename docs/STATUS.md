# Project status

[Team guide](../README.md) · Last checked 18 December 2026

## What a teammate can reproduce

| Work | State | Evidence and scope |
|---|---|---|
| New project | Local work | Phase 6 on `feature/phase-6-ai-evaluation`, based on Phase 5 commit `1284d71`. |
| Frontend | Running locally | [Farmer app](../frontend/src/FarmApp.tsx) includes accounts, farms, drawing, seasons, multi-layer [satellite comparison](../frontend/src/SatelliteAnalysis.tsx), [inspection zones & visits](../frontend/src/InspectionZones.tsx) and [AI/ML evaluation](../frontend/src/AiEvaluation.tsx). Diagnostics remain at /status. |
| Backend | Running locally | Health, local account sessions, owner-scoped farms, boundary history, seasons, Sentinel-2/Sentinel-1 analysis, priority zones, field visits, M01/M03 ML benchmarks and EN/MR/HI grounded explanations. See the [contract](API.md). |
| Database | Phase 6 schema | [Migration 0006_ai_evaluations](../backend/migrations/versions/0006_ai_evaluations.py) adds `ai_evaluations`. |
| Farmer interface | Design prototype | [Figma](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=9-3244) contains 10 mobile and 10 web screens. The 179 navigation links were checked in Figma. Voice, AI and visits are examples. |
| Spectral comparison | Standalone experiment | [Research notes](RESEARCH.md) record the four plot counts, thresholds, sources and limits. Desktop and mobile viewport checks passed. |
| Live monitoring | Sentinel-2 + Sentinel-1 on demand | Earth Search Sentinel-2 L2A (6 indices) and Planetary Computer Sentinel-1 RTC work on demand. Bhoonidhi LISS-IV and DLR EnMAP downloads report `blocked` without credentials (DLR archive STAC search & 30 m pixel check run live). Scheduled monitoring, zones, weather, alerts and AI remain planned. |

Follow [Setup](SETUP.md) with a private local password. The older CropMonitor checkout is separate.

## Phase 1 task board

**Current position** — Phase 6 (`M01`–`M03`) is complete locally. Phase 5 rules and the zero-GPU EN/MR/HI template fallback are retained; XGBoost training is explicitly deferred until held-out field labels accumulate. Next is Phase 7 (weather, history and monitoring).

## Phase 6 task board

Branch is `feature/phase-6-ai-evaluation`.

| Task | State | Evidence |
|---|---|---|
| M01 · K-Means & Isolation Forest vs rules | Done locally | [ml_eval.py](../backend/app/ml_eval.py) benchmarks runtime, peak memory, agreement, misses and false alarms against Phase 5 rules; retains rules when unsupervised models inflate false alarms. |
| M02 · Nemotron, Qwen & EN/MR/HI fallback | Done locally | [assistant.py](../backend/app/assistant.py) verifies dates, location, uncertainty and exact numeric grounding in English, Marathi and Hindi; rejects ungrounded/hallucinated replies and falls back to deterministic templates without a GPU. |
| M03 · XGBoost supervised readiness gate | Done locally (Deferred) | [ml_eval.py](../backend/app/ml_eval.py) checks minimum `5` labeled farms, `25` visits and `2` seasons; returns `deferred` with missing-evidence counts until field labels exist. |

30 backend pytest cases, `tsc --noEmit && vite build`, [verify_phase6.py](../verify_phase6.py) and Phases 2–5 browser regression suites passed on 18 December 2026.

## Phase 5 task board

Branch is `feature/phase-5-inspection-zones`.

| Task | State | Evidence |
|---|---|---|
| Z01 · Rule baseline & source ablation | Done locally | [zones.py](../backend/app/zones.py) enforces minimum coverage (`50%`), age limits (`45d`), minimum gap (`3d`), boundary/season matching and correlated-index safeguards; verified in [test_phase5.py](../backend/tests/test_phase5.py) including removing Sentinel-1 or Sentinel-2. |
| Z02 · Clipped disconnected zones & water overlay | Done locally | [zones.py](../backend/app/zones.py) polygonizes connected patches, clips strictly to the saved boundary, reconciles priority zone `area_m2` with `field_area_m2`, and isolates `possible_water` (`is_overlay=true`) without double counting. |
| Z03 · Patch next steps & independent visits | Done locally | [inspections.py](../backend/app/inspections.py) and [InspectionZones.tsx](../frontend/src/InspectionZones.tsx) show patch details, practical next checks and save farmer visits preserved across analysis deletion, passing 27 pytest cases and [verify_phase5.py](../verify_phase5.py) (plus Phase 2–4 regression suites). |

## Phase 4 task board

Branch is `feature/phase-4-satellite-coverage`.

| Task | State | Evidence |
|---|---|---|
| D01 · Optical indices (`NDRE`, `NDMI`, `NDWI`, `EVI`, `SAVI`) | Done locally | [geospatial.py](../backend/app/geospatial.py) computes 10 m (`NDVI`, `NDWI`, `EVI`, `SAVI`) and true native 20 m (`NDRE`, `NDMI`) layers; verified in [test_phase4.py](../backend/tests/test_phase4.py) and live Earth Search scene `S2C_43QDB_20261209_0_L2A`. |
| D02 · Sentinel-1 RTC radar | Done locally | [radar.py](../backend/app/radar.py) matches `(orbit_state, relative_orbit, instrument_mode)` and `VV`/`VH`, computes `VH/VV` dB and `ΔVH` dB separately from optical greenness; verified in unit tests, live Planetary Computer scene `S1D_IW_GRDH_1SDV_20261124T005405_20261124T005430_005602_00ABCA_rtc`, and cloudy-optical fallback. |
| D03 · Resourcesat-2A LISS-IV (5.8 m) | Evaluated / Blocked without creds | [providers_extra.py](../backend/app/providers_extra.py) documents free Bhoonidhi eligibility & registration requirement (`BHOONIDHI_USER_ID` / `BHOONIDHI_PASSWORD`); returns `blocked` at ₹0 when unconfigured, `no_data`/`blocked` on mock tests. |
| D04 · EnMAP Hyperspectral (30 m) | Evaluated / Blocked without DLR creds | [providers_extra.py](../backend/app/providers_extra.py) queries live DLR EOC STAC `ENMAP_HSI_L2A`, checks pure unmixed 30 m interior pixel count (`>= 12`), and reports `insufficient_pixels` on small fields or `blocked` when `DLR_EOC_USERNAME`/`DLR_EOC_PASSWORD` are unset. |

25 backend pytest cases, `tsc --noEmit && vite build`, [verify_phase4.py](../verify_phase4.py), [verify_phase3.py](../verify_phase3.py), and [verify_phase2.py](../verify_phase2.py) all passed on 18 December 2026.

## Phase 3 task board

Branch is `feature/phase-3-sentinel-2`.

| Task | State | Evidence |
|---|---|---|
| S01 · Sentinel-2 STAC search & deduplication | Done locally | [satellite.py](../backend/app/satellite.py) resolves `blue`/`green`/`red`/`nir`/`scl`, preserves `scale`/`offset`/`nodata`, deduplicates scenes and classifies outages. Tested with mocked STAC and live Earth Search scene `S2C_43QDB_20261209_0_L2A`. |
| S02 · Raster alignment, NDVI & area reconciliation | Done locally | [geospatial.py](../backend/app/geospatial.py) reads minimal 10 m windows, resamples 20 m `SCL` nearest-neighbour, applies calibration once, masks zero denominators and clouds, and reconciles valid + unknown area (`0.08%` UTM-vs-geodesic diff on live test). |
| S03 · Analysis schema, job lifecycle & protected layers | Done locally | [0003_analyses](../backend/migrations/versions/0003_analyses.py), [analysis_service.py](../backend/app/analysis_service.py) and [analyses.py](../backend/app/analyses.py) pass 21 pytest cases covering `ready`, `no_data`, `failed`, historical boundary binding and `401`/`404` owner isolation. |
| S04 · Visible, Compare & Inspect UI | Done locally | [SatelliteAnalysis.tsx](../frontend/src/SatelliteAnalysis.tsx) passes `tsc --noEmit && vite build` and desktop `1366 × 1000` + mobile `390 × 844` checks in [verify_phase3.py](../verify_phase3.py) (plus [verify_phase2.py](../verify_phase2.py) regression). |

## Phase 2 task board

Owner is Codex on `feature/phase-2-farm-registration`. See [implementation notes](PHASE2.md).

| Task | State | Evidence |
|---|---|---|
| B01 · Accounts, farms and seasons | Done locally | Two accounts, sign-in/out, expiry, hashed password/token storage, CSRF and ownership checks pass in [API tests](../backend/tests/test_phase2.py). |
| B02 · Geometry, area and versions | Done locally | Reject malformed outlines, close four corners, normalize winding, compare PostGIS with pyproj, preserve prior versions and reject stale edits. Migration upgrade/downgrade retains Phase 1 farms. |
| B03 · Drawing and farmer screens | Done locally | Desktop 1366 × 1000 and mobile emulation 390 × 844 pass the full [browser flow](../frontend/tests/farms.mjs). Two farms survive refresh and sign-in. Pointer input, desktop marker dragging, manual coordinates, seasons and boundary history verified. |

Seventeen backend tests and the production build pass. The [browser runner](../verify_phase2.py) uses an isolated temporary database and removes its sample accounts and farms afterwards. Both the blocked-tile fallback and a fresh saved farm with all visible live OpenStreetMap tiles passed. Screenshots are in the ignored frontend/test-results folder. Test data is synthetic. Physical-device testing and independent installation remain open.

| ID | Work | State | Owner | Branch or issue | Evidence and remaining work |
|---|---|---|---|---|---|
| F01 | FastAPI health check | Done | Codex | feature/phase-1-foundation | [Five tests](../backend/tests/test_health.py) passed, including 200, 503 and sanitised failures. |
| F02 | React status page | Done | Codex | feature/phase-1-foundation | [Browser tests](../frontend/tests/browser.mjs) passed for live data, checking, interrupted API, missing extension and retry. |
| F03 | Farm and boundary migration | Done | Codex | feature/phase-1-foundation | [Disposable database test](../backend/tests/test_migrations.py) passed for upgrade, indexes, invalid and changed outlines, rollback and re-upgrade. |
| F04 | Startup and onboarding | In review | Codex | feature/phase-1-foundation | [Start](../start.ps1) and [stop](../stop.ps1) implemented. Independent second-machine test open. |
| R01 | Standalone preview review | Done | Codex | feature/phase-1-foundation | [Preview checks](../frontend/tests/browser.mjs) passed on both viewports. |

## Local verification on 17 December 2026

- Installed from a clean copy on this laptop using a new Python environment, npm clean install, separate credentials, port 55439 and a new Compose volume. Dependency checks, production build and all six pytest cases passed. Startup migrated a fresh PostGIS database to `0001_farms`.
- Stopped only the isolated test database. With both web servers still running, the proxy returned 200 → 503 → 200. Both viewports reported database unavailable and spatial extension unknown. The open page recovered automatically. The full browser suite passed again. Shutdown stopped the test services and freed the three listening ports.
- Chrome at 1366 × 900 and mobile emulation at 390 × 844 passed the dashboard and offline preview tests. Reviewed both layouts. Mobile results cover emulated touch input only.
- The preview reproduced Broccoli 7.0%, Grapes 5.3%, Celery 12.3% and Romaine lettuce 1.1%. All three views, mouse and touch dragging, keyboard navigation, excluded edges and largest-patch selection passed for all four plots.

## Claiming work

To claim a task, enter your name and branch or issue. Move it to **In progress**, then **In review**. Mark **Done** only when the evidence is linked. If blocked, give the reason and the next check. Add the next phase's task IDs from the roadmap when work is ready to start.

## How to keep this current

At every handoff, update the evidence above, mark the completed roadmap item and add the next concrete task. Attach a test result, a commit or a screenshot without private farm details. Move completed history to the [changelog](../CHANGELOG.md).
