# Project status

[Team guide](../README.md) · Last checked 17 December 2026

## What a teammate can reproduce

| Work | State | Evidence and scope |
|---|---|---|
| New project | Local setup | [Repository](https://github.com/kunalbharadi/Crop-Health-Monitor) on `main`. Initial commit `059c134` contained README and ignore rules only. The setup and documentation were local at the time of this review. |
| Frontend | Dependencies ready | [Manifest](../frontend/package.json), [lockfile](../frontend/package-lock.json) and [Vite config](../frontend/vite.config.ts). Dependency tree and TypeScript configuration checks passed. No `index.html` or `src` application yet. |
| Backend | Dependencies ready | [Python package](../backend/pyproject.toml) installs with the geo and test extras. `pip check` passed. The [app package](../backend/app/__init__.py) contains a docstring only. |
| Database | Tested locally | [Compose](../compose.yaml) runs PostgreSQL 18.7 and PostGIS 3.7.0. Python connected to `crop_monitor`. A synthetic 100 × 100 projected square returned 10,000 square units. No farm migrations yet. |
| Farmer interface | Design prototype | [Figma](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=9-3244) contains 10 mobile and 10 web screens. The 179 navigation links were checked in Figma. Voice, AI and visits are examples. |
| Spectral comparison | Standalone experiment | [Research notes](RESEARCH.md) record the four plot counts, thresholds, sources and limits. Scripted interactions passed. Final browser review remains open. |
| Live monitoring | Planned | No satellite provider, weather feed, scheduler, trained stress model or live advisory is connected in this repository. |

Before relying on a clone, check for `compose.yaml`, `backend/pyproject.toml` and `frontend/package-lock.json`. If absent, request the setup snapshot from the maintainer. A design link or an older project checkout cannot supply those files.

## Phase 1 task board

**Current position** — Phase 0 is complete locally. Phase 1 is ready to start. The first farmer demo comes at the end of Phase 3. See the [phase plan and acceptance checks](ROADMAP.md).

| ID | Work | State | Owner | Branch or issue | Handoff evidence needed |
|---|---|---|---|---|---|
| F01 | FastAPI health check | Ready | Unassigned | — | 200 and 503 tests, no secrets in errors |
| F02 | React shell and health display | Ready with fixtures | Unassigned | — | Live success and failure through the proxy after F01 |
| F03 | Farm and boundary migration | Ready | Unassigned | — | Upgrade on disposable database, spatial index and invalid boundary test |
| F04 | Startup and onboarding | Waiting for F01–F03 | Unassigned | — | Second-machine startup, failure recovery and shutdown verified |
| R01 | Standalone preview review | Independent | Unassigned | — | [Test record](TESTING.md) for desktop and mobile controls |

To claim a task, enter your name and branch or issue. Move it to **In progress**, then **In review**. Mark **Done** only when the evidence is linked. If blocked, give the reason and the next check. Add the next phase's task IDs from the roadmap when work is ready to start.

## How to keep this current

At every handoff, update the evidence above, mark the completed roadmap item and add the next concrete task. Attach a test result, a commit or a screenshot without private farm details. Move completed history to the [changelog](../CHANGELOG.md).
