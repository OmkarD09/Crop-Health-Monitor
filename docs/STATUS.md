# Project status

[Team guide](../README.md) · Last checked 17 December 2026

## What a teammate can reproduce

| Work | State | Evidence and scope |
|---|---|---|
| New project | Local work | Phase 1 files on `feature/phase-1-foundation` based on `8f42623`. Use a copy that includes [start.ps1](../start.ps1). |
| Frontend | Running locally | [React status page](../frontend/src/App.tsx) and [Vite proxy](../frontend/vite.config.ts). TypeScript checks and production build passed. |
| Backend | Running locally | [FastAPI health check](../backend/app/main.py) and [response contract](API.md) cover database and extension availability. |
| Database | Migrated locally | [Compose](../compose.yaml) runs PostgreSQL with PostGIS 3.7.0. Revision [0001_farms](../backend/migrations/versions/0001_farms.py) installed. No farmer records required. |
| Farmer interface | Design prototype | [Figma](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=9-3244) contains 10 mobile and 10 web screens. The 179 navigation links were checked in Figma. Voice, AI and visits are examples. |
| Spectral comparison | Standalone experiment | [Research notes](RESEARCH.md) record the four plot counts, thresholds, sources and limits. Desktop and mobile viewport checks passed. |
| Live monitoring | Planned | No satellite provider, weather feed, scheduler, trained stress model or live advisory is connected in this repository. |

Follow [Setup](SETUP.md) with a private local password. The older CropMonitor checkout is separate.

## Phase 1 task board

**Current position** — Phase 1 implementation is local. A teammate must still repeat [second-machine acceptance](TESTING.md#second-machine-acceptance) to close F04. Phase 2 will cover B01 (accounts and farms), B02 (boundary and area validation) and B03 (drawing and saving farms). The first farmer demo comes at the end of Phase 3.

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
