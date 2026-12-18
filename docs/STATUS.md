# Project status

[Team guide](../README.md) · Last checked 18 December 2026

## What a teammate can reproduce

| Work | State | Evidence and scope |
|---|---|---|
| New project | Local work | Phase 3 on `feature/phase-3-sentinel-2`, based on `9b3252d`. |
| Frontend | Running locally | [Farmer app](../frontend/src/FarmApp.tsx) includes accounts, farms, drawing, seasons and [satellite comparison](../frontend/src/SatelliteAnalysis.tsx). Diagnostics remain at /status. |
| Backend | Running locally | Health, local account sessions, owner-scoped farms, boundary history, seasons and Sentinel-2 analysis jobs/layers. See the [contract](API.md). |
| Database | Phase 3 schema | [Migration 0003_analyses](../backend/migrations/versions/0003_analyses.py) adds observations, analyses and observation links. |
| Farmer interface | Design prototype | [Figma](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=9-3244) contains 10 mobile and 10 web screens. The 179 navigation links were checked in Figma. Voice, AI and visits are examples. |
| Spectral comparison | Standalone experiment | [Research notes](RESEARCH.md) record the four plot counts, thresholds, sources and limits. Desktop and mobile viewport checks passed. |
| Live monitoring | Sentinel-2 on demand | Earth Search Sentinel-2 L2A search and NDVI comparison work on demand. Scheduled monitoring, Sentinel-1/Resourcesat-2A/EnMAP, weather, alerts and AI remain planned. |

Follow [Setup](SETUP.md) with a private local password. The older CropMonitor checkout is separate.

## Phase 1 task board

**Current position** — Phase 3 is complete locally. Phase 1 second-machine acceptance remains open. Next is Phase 4, expanding satellite indices and radar coverage.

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
