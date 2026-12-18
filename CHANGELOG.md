# Changelog

[Team guide](README.md) · Record completed work here. Future work belongs in the [roadmap](docs/ROADMAP.md).

## Unreleased

### Farmer-friendly map UX, intentional corners & honest satellite layer controls

**Implemented (`feature/map-and-satellites`):**
- Rebuilt [FarmMap.tsx](frontend/src/FarmMap.tsx), [BoundaryEditor.tsx](frontend/src/BoundaryEditor.tsx), and [LocationSearch.tsx](frontend/src/LocationSearch.tsx) with a Google Maps-style floating top bar (village/town/landmark search + **Clear search**, **Street | Satellite | Satellite + Labels** switcher via [basemaps.ts](frontend/src/basemaps.ts) and [BasemapSwitch.tsx](frontend/src/BasemapSwitch.tsx)), bottom-right `+`/`−` zoom controls, **Use my location**, **Fit boundary**, active wheel/pinch zoom, visible attribution, and tile failure notices. Using Esri World Imagery + Reference Boundaries & Places + OpenStreetMap (or `VITE_SAT_TILE_URL`) with zero unofficial Google tile URLs.
- Changed corner entry to start in **Explore mode** where normal map clicks add zero corners and markers are locked. Added explicit **Add farm corners** drawing mode (**Undo last corner**, **Finish drawing**, **Cancel drawing** restoring pre-session snapshot) and explicit **Edit boundary** corner-drag mode while keeping manual coordinate entry and search/basemap corner preservation.
- Added migration [0010_allow_three_corner_polygons.py](backend/migrations/versions/0010_allow_three_corner_polygons.py) and updated [farms.py](backend/app/farms.py) to validate triangles (`>= 3` distinct corners, no crossing edges, valid geodesic area).
- Separated **Background map (`Street | Satellite | Satellite + Labels`)** controls from **Crop-analysis overlay** controls (**Show overlay** / **Show priority zone overlays**, opacity sliders) and added **Date-vs-Date (`Compare against`)** baseline NDVI swipe comparison plus a single-page **Print walk sheet** checklist across [SatelliteAnalysis.tsx](frontend/src/SatelliteAnalysis.tsx) and [InspectionZones.tsx](frontend/src/InspectionZones.tsx).
- Added opt-in 30 m Planetary Computer **HLS (`hls2-s30` / `hls2-l30`) & Landsat C2 L2 (`landsat-c2-l2`)** optical cloud fallback (`optical_30m_ndvi`) in [hls_optical.py](backend/app/hls_optical.py) enforcing per-pixel Fmask/QA_PIXEL cloud/shadow masking and `>= 12` unmixed interior 30 m pixels.
- Added layer provenance & honesty metadata (`observed_at`, `coverage_fraction`, `quality_note`, `contributing_sources`, `excluded_sources`, `four_source_combined`) in [analyses.py](backend/app/analyses.py), [api.ts](frontend/src/api.ts), and Sentinel-1 orbit-mismatch pair notes in [radar.py](backend/app/radar.py). Added wavelength-aware EnMAP `METADATA.XML` band selection (`providers_extra.py`), credential-gated Bhoonidhi/DLR ingestion, and an authenticated bounded **Research Lab** GeoTIFF/ENVI `.hdr` analyzer ([hyperspectral_lab.py](backend/app/hyperspectral_lab.py), [hyperspectral_routes.py](backend/app/hyperspectral_routes.py), [ProfileView.tsx](frontend/src/ProfileView.tsx)).

**Verified:**
- Live unmocked satellite script ([verify_live_satellites.py](scripts/verify_live_satellites.py)) verified Sentinel-2 (`S2C_43QDB_20261209_0_L2A`, 7 layers including NDVI `0.7076`) and Sentinel-1 (`S1D_IW_GRDH_1SDV_20261218T005404_...` paired with `2026-11-24`, `VV`/`VH` & `ΔVH`) end to end, plus live DLR EnMAP STAC query (`ENMAP01-____L2A-DT0000226796_20261114T060850Z_...`, `36` unmixed 30 m pixels) hitting `blocked` (`dlr_eoc_credentials_required`) and Bhoonidhi hitting `blocked` (`registration_and_api_enablement_required`).
- Added unit/API suites [test_phase11_satellites.py](backend/tests/test_phase11_satellites.py) and [test_phase12_enhancements.py](backend/tests/test_phase12_enhancements.py) and browser suite [verify_map_layers.py](verify_map_layers.py) ([phase11_map_layers.mjs](frontend/tests/phase11_map_layers.mjs)); verified alongside Phases 2–9 browser regression suites, full pytest suite, and `tsc --noEmit && vite build`.

**Blocked / Outstanding:**
- Live Resourcesat-2A LISS-IV (Bhoonidhi) and EnMAP (DLR EOC) raster ingestion remain **blocked** at ₹0 without registered official credentials (`BHOONIDHI_USER_ID`/`BHOONIDHI_PASSWORD`, `DLR_EOC_USERNAME`/`DLR_EOC_PASSWORD`; tested locally via HTTP mocks only).
- Physical real-farm accuracy validation, second-machine setup verification (`F04`), and final live team demonstration remain outstanding.

### 18 December 2026 — Phase 10 release packaging, offline redacted demo and team presentation kit

- Documented all configuration environment keys in [.env.example](.env.example) and updated [README.md](README.md) and [SETUP.md](docs/SETUP.md) with clean-install and offline demo startup paths (`H01`).
- Added synthetic redacted fixture [samples/redacted_demo.json](samples/redacted_demo.json), self-contained offline demonstration runner [scripts/run_offline_demo.py](scripts/run_offline_demo.py), and `.\demo_offline.ps1` wrapper enabling full 5-tab walkthroughs without internet, private boundaries or paid APIs (`H01`).
- Updated [ARCHITECTURE.md](docs/ARCHITECTURE.md) and published [PROJECT_REPORT.md](docs/PROJECT_REPORT.md), [DEMO_SLIDES.md](docs/DEMO_SLIDES.md), and [DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) clearly distinguishing Live, Offline Redacted Demo, Archived (`AVIRIS Salinas`), and Illustrative (`Figma`) views (`H02`).
- Verified clean-install safety and offline demo via [test_phase10.py](backend/tests/test_phase10.py), `scripts/run_offline_demo.py --smoke-check`, 38 passing backend pytest cases, and `tsc --noEmit && vite build`.

### 18 December 2026 — Phase 9 validation infrastructure, laptop resource report and research prototype gate

- Added migration `0009_field_validation` and owner-scoped endpoints (`PATCH /api/farms/{id}/validation-settings`, `GET/POST /api/farms/{id}/validation-samples`, `GET /api/validation/report`) enforcing farmer validation consent, strict `evaluation` vs `training` farm split isolation, flagged + typical patch sampling, and exclusion of `unknown` ground outcomes from accuracy/error denominators ([validation.py](backend/app/validation.py), [validation_routes.py](backend/app/validation_routes.py)) (`V01`).
- Added live `V01` consent/sample controls in [InspectionZones.tsx](frontend/src/InspectionZones.tsx) and the `V01`/`V02` prototype report & laptop resource telemetry panel in [ProfileView.tsx](frontend/src/ProfileView.tsx).
- Published [VALIDATION_REPORT.md](docs/VALIDATION_REPORT.md) recording regression, access-control and outage verification across Phases 2–9, measured laptop CPU/RAM/PostGIS timings (`scripts/run_v02_benchmark.py`), known limitations and explicit **research prototype** classification with open field-effectiveness claims (`V02`).
- Verified with 36 backend pytest cases (`test_phase9.py` + `0001`–`0009` migrations), `tsc --noEmit && vite build`, `verify_phase9.py`, and Phases 2–8 Playwright regression suites.

### 18 December 2026 — Phase 8 5-tab farmer UX, EN/MR/HI localization and accessibility

- Connected the 5-tab farmer workspace (**Home**, **My Farm**, **Alerts**, **Ask AI**, **Profile**) across desktop navigation and a mobile bottom bar with live cross-tab synchronization and explicit empty/no-data states ([FarmApp.tsx](frontend/src/FarmApp.tsx), [HomeView.tsx](frontend/src/HomeView.tsx), [ProfileView.tsx](frontend/src/ProfileView.tsx)) (`U01`).
- Added migration `0008_farmer_preferences` and `PATCH /api/auth/preferences` persisting `preferred_language` (`en`/`mr`/`hi`), `large_text`, `read_aloud` and `alerts_enabled` across sessions and logins ([accounts.py](backend/app/accounts.py)).
- Added full EN/MR/HI localization ([i18n.ts](frontend/src/i18n.ts)), localized `?lang=` timeline/alert rendering ([monitoring.py](backend/app/monitoring.py)), plain-language template summaries without raw index jargon ([assistant.py](backend/app/assistant.py)), colour-independent zone/status symbols, WAI-ARIA tablist keyboard navigation, `>= 44px` touch targets, dated stale-image notices (`> 14` days), and Web Speech read-aloud / voice input with permanent readable transcript fallback ([speech.ts](frontend/src/speech.ts)) (`U02`).
- Verified with 34 backend pytest cases (`test_phase8.py` + `test_migrations.py` `0001`–`0008`), `tsc --noEmit && vite build`, `verify_phase8.py`, and Phases 2–7 Playwright regression suites.

### 18 December 2026 — Phase 7 weather, monitoring and timeline history

- Added attributed Open-Meteo observations and forecasts with 2-decimal centroid privacy rounding, `°C`/`mm` units, PostgreSQL caching and graceful offline fallback (`W01`).
- Added bounded monitoring checks, optional background scheduler (`MONITOR_INTERVAL_SECONDS`), visible downtime gap logging and `UNIQUE (farm_id, dedup_key)` alert deduplication across repeated scene runs (`W02`).
- Added unified alert, completed visit and measured recovery timeline (`recovery_recorded_at`) in [WeatherMonitoring.tsx](frontend/src/WeatherMonitoring.tsx) (`W03`).
- Added migration `0007_weather_monitoring_alerts` and verified with 32 backend pytest cases plus Phases 2–7 Playwright browser suites.

### 18 December 2026 — Phase 6 AI, ML benchmark and grounded multilingual explanations

- Added K-Means (`k=4`) and Isolation Forest benchmarks against the Phase 5 rule baseline recording runtime, peak memory, agreement, misses and false alarms (`M01`).
- Added English, Marathi and Hindi grounded explanations comparing local Ollama Nemotron/Qwen candidates against a deterministic zero-GPU template fallback with strict date/location/number/uncertainty verification (`M02`).
- Added supervised XGBoost readiness gate deferring training until independent held-out farm and season labels accumulate (`M03`).
- Added migration `0006_ai_evaluations`, owner-scoped evaluation/assistant endpoints, frontend `Ask AI and model evaluation` panel, and verified with 30 backend pytest cases plus Phases 2–6 Playwright browser checks.

### 18 December 2026 — Phase 5 priority inspection zones and field visits

- Added transparent temporal rule baseline (`Z01`) requiring minimum 50% clear coverage, 3–45 day gaps, matching boundary versions and non-correlated source rules, with alert downgrades/withholding and source-ablation support.
- Added clipped non-overlapping priority zones (`check_first`, `moderate_decline`, `watch`, `stable`, `insufficient_data`) preserving disconnected patches and reconciling total zone area with `field_area_m2`, plus a separate `possible_water` overlay (`Z02`).
- Added migration `0005_zones_and_inspections`, owner-scoped zone and inspection APIs, interactive priority zone map, practical next inspection steps, and independent farmer visit/recovery logging (`Z03`).
- Verified with 27 backend pytest cases and Playwright desktop/mobile checks across Phases 2–5 (`verify_phase2.py` through `verify_phase5.py`).

### 18 December 2026 — Phase 4 multi-index optical, Sentinel-1 radar and LISS-IV / EnMAP evaluation

- Added Sentinel-2 `NDRE` (20 m), `NDMI` (20 m), `NDWI` (10 m), `EVI` (10 m) and `SAVI` (10 m) calculations using native 10 m and 20 m grids (`D01`).
- Added Planetary Computer `sentinel-1-rtc` radar ingestion with SAS signing, orbit/mode/polarisation compatibility matching, `VH/VV` dB and temporal `ΔVH` dB layers, kept separate from optical greenness and active during cloudy optical passes (`D02`).
- Added Bhoonidhi Resourcesat-2A LISS-IV (`D03`) and DLR EnMAP `ENMAP_HSI_L2A` (`D04`) availability and 30 m unmixed-pixel adequacy evaluators, recording explicit `blocked` / `insufficient_pixels` / `no_data` states.
- Added migration `0004_multi_source`, named layer/grid endpoints, frontend layer switcher, and multi-source availability cards; verified with 25 backend pytest cases, live 4-source run, and Phase 2–4 Playwright browser checks.

### 18 December 2026 — Phase 3 Sentinel-2 observation and NDVI comparison

- Added Earth Search Sentinel-2 Level-2A STAC search (`S01`) with scene deduplication, band/SCL asset resolution, calibration metadata preservation and retry/error classification.
- Added minimal-window raster clipping, 10 m grid alignment, nearest-neighbour 20 m SCL masking, single-application reflectance calibration, zero-denominator NDVI masking and fractional boundary area reconciliation (`S02`).
- Added migration `0003_analyses` (`observations`, `analyses`, `analysis_observations`), owner-scoped analysis lifecycle endpoints, protected PNG/grid delivery and startup recovery for interrupted jobs (`S03`).
- Added **Visible**, **Compare** and **Inspect** views with synchronized bounds, touch/keyboard split slider, pixel inspection and `no_data`/`failed`/retry states in farm details (`S04`).
- Verified with 21 backend pytest cases, live Earth Search scene retrieval (`S2C_43QDB_20261209_0_L2A`) and desktop/mobile Playwright checks (`verify_phase2.py` and `verify_phase3.py`).

### 17 December 2026 — Phase 2 farm registration

- Added local account registration, sign-in, expiring sessions, sign-out, request origin checks and CSRF protection.
- Added owner-scoped farm and season APIs, validated geographical outlines, geodesic area preview and boundary history with stale-edit detection.
- Built responsive sign-in, farm list, map/coordinate entry, boundary review and season screens. Moved diagnostics to /status.
- Added isolated API and browser acceptance tests with synthetic data. See [Phase 2](docs/PHASE2.md) for account, map and deployment limitations.

### 17 December 2026 — Phase 1 local implementation

- Connected the React status page to FastAPI through Vite. Added separate PostgreSQL and PostGIS results, manual retry and automatic checks.
- Added the first Alembic farm and boundary migration with spatial indexing, geodesic area and active boundary validation.
- Added local start and stop scripts, API tests, a disposable migration test and Chrome checks for the status page and offline comparison.
- Verified a clean install, real database failure, automatic recovery and shutdown on the development laptop. [Second-machine acceptance](docs/TESTING.md#second-machine-acceptance) remains open.

### 17 December 2026 — Team work plan

- Divided the planned development into ten phases after local setup. Added task IDs, suggested roles, dependencies, acceptance checks and a Phase 1 board. The first farmer demo uses a saved boundary and dated Sentinel-2 imagery.

### 17 December 2026 — Development setup and research

- Configured the local database in Docker with dedicated storage and a loopback port. Verified a PostGIS area query and Python connectivity.
- Installed frontend and Python dependencies in the new workspace. Updated the translation packages after an npm advisory. The repeat audit reported zero known vulnerabilities at installation time.
- Verified the TypeScript configuration, Python package consistency and in-memory GeoTIFF read/write. The FastAPI test client emitted a deprecation warning about its HTTP transport. Check that dependency when introducing API tests.
- Built a separate offline comparison using four plots from NASA/JPL AVIRIS data. Verified the two dataset hashes, numerical results and scripted controls. Visual sign-off is pending.
- Added developer documentation, proposed contracts and a handoff checklist. No production app or live satellite feed was released.

### 16 December 2026 — Planning and design

- Created a separate Crop Health Monitor repository. Kept the original CropMonitor project independent.
- Designed five farmer-facing tabs and five supporting screens for each of mobile and desktop in Figma. Used illustrative crop and weather conditions.
- Prioritised a field inspection workflow, free data and local processing. Deferred supervised predictions until field observations can support validation.
