# Changelog

[Team guide](README.md) · Record completed work here. Future work belongs in the [roadmap](docs/ROADMAP.md).

## Unreleased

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
