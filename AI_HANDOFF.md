# Crop Health Monitor · AI agent handoff

Updated 18 December 2026. This snapshot covers Phases 0–10 (`F01`–`H02`) plus map UX, intentional corner editing, and honest satellite provenance updates on `feature/map-and-satellites` as a **`research_prototype`**. Read this first, then open the linked files for the task at hand.

## What we are building

Crop Health Monitor is a student project for farmers, especially those managing small fields. Its central question is **“Where should I walk first, and what should I look for?”** A farmer saves a field once. The finished app should compare observations over time, highlight specific patches worth visiting, show the evidence and let the farmer record what they found.

Imagine a farmer opening a cotton field after a cloudy week. The app should show the date of the last usable image, which part of the field was visible and which part remains unknown. Once comparable dates exist, it can identify a patch where greenness changed and suggest comparing the plants, soil and water supply with a nearby row. A visit records what the farmer saw. A later measurement is needed to establish recovery.

The first demo ends at Phase 3 with a single dated comparison. Inspection priorities follow in Phase 5, a farmer pilot in Phase 8 and a reproducible release in Phase 10. An unusual signal alone cannot establish disease, nutrient deficiency, waterlogging or a treatment. Never invent readings or present missing coverage as healthy vegetation.

## Where to resume

| Item | State at handoff |
|---|---|
| Repository | [kunalbharadi/Crop-Health-Monitor](https://github.com/kunalbharadi/Crop-Health-Monitor). Work inside the folder named `Crop Health Monitor`. The sibling `CropMonitor` is an older, independent project. |
| Git history | Setup `8f42623` → ... → Phase 10 `c8460ae` → current branch `feature/map-and-satellites` (`0010_allow_three_corner_polygons`, map UX & satellite honesty). |
| Working today | Full 5-tab farmer UX (EN/MR/HI), Google Maps-style [FarmMap](frontend/src/FarmMap.tsx) (`Explore` default, **Add farm corners** / **Undo** / **Finish** / **Cancel** / **Edit boundary**, **Street \| Satellite** via OSM & Esri World Imagery, `>= 3` corner triangle support), separated overlay visibility/opacity controls, live-verified Sentinel-2 & Sentinel-1 (`verify_live_satellites.py`), `contributing_sources` / `excluded_sources` / `four_source_combined` provenance, `V01`/`V02` capture, priority zones, visits, weather, alerts, AI templates, and offline demo (`.\demo_offline.ps1`). |
| Blocked / Still open | **Blocked at ₹0:** live Resourcesat-2A LISS-IV (Bhoonidhi) & EnMAP (DLR EOC) raster ingestion (credential-gated code implemented + HTTP-mock tested; real downloads require official accounts). **Outstanding:** real-farm accuracy validation (`0` external trials), second-machine install (`F04`), final live team demonstration / presenter MP4, and XGBoost training (`>= 5` labeled farms, `25` visits). |
| Planned | Team demo presentation/video capture, second-machine verification (`F04`), and external farmer field trials. |
| Constraints | Keep additional spend at ₹0. Development laptop has 24 GB RAM and 6 GB GPU memory. Prefer small raster windows, bounded jobs and a CPU path. Keep secrets, private coordinates and imagery out of Git and shared logs. |

Before changing code, inspect `git status -sb`, `git log -5 --oneline` and [STATUS](docs/STATUS.md). Preserve local work. When asked to start Phase 3, branch from the latest Phase 2 work including this guide. Suggested name is `feature/phase-3-sentinel-2`. If a Phase 3 branch already exists, inspect it before creating another. Follow the user's branch, commit and push instructions. Keep progress messages short.

### Start the existing app

Open Docker Desktop. From the parent folder in Windows PowerShell, use the quotes because the directory contains spaces.

```powershell
Set-Location "Crop Health Monitor"
git status -sb
.\start.ps1
```

On a new computer follow [SETUP](docs/SETUP.md) first. Generate a private local password for a fresh database. Preserve an existing volume and its matching credentials. Startup applies migrations and starts both web services. Open [My farms](http://127.0.0.1:5174/) or [System status](http://127.0.0.1:5174/status). The API listens on port 8001 and PostGIS on host port 55432 by default. Ctrl+C stops the web processes. Run `.\stop.ps1` from a second project terminal for full shutdown.

### How the current code fits together

| Start here | What to reuse |
|---|---|
| [FarmApp.tsx](frontend/src/FarmApp.tsx) | Account form, farm list, FarmDetail, crop seasons and version selector. Add the Phase 3 entry point to a saved farm. |
| [BoundaryEditor.tsx](frontend/src/BoundaryEditor.tsx) and [FarmMap.tsx](frontend/src/FarmMap.tsx) | Intentional `Explore` default, **Add farm corners** (**Undo** / **Finish** / **Cancel**), **Edit boundary** corner dragging, manual coordinates, `>= 3` triangle area preview, Photon search & legal **Street \| Satellite** basemaps ([basemaps.ts](frontend/src/basemaps.ts)). |
| [api.ts](frontend/src/api.ts) and [main.tsx](frontend/src/main.tsx) | Typed requests through Vite's /api proxy, cookie and CSRF handling, display units and page selection. [App.tsx](frontend/src/App.tsx) is diagnostics. |
| [main.py](backend/app/main.py) and [accounts.py](backend/app/accounts.py) | FastAPI router registration, safe errors, origin checks, scrypt password hashes, 12-hour sessions and authenticated User dependency. |
| [farms.py](backend/app/farms.py) and [database.py](backend/app/database.py) | Owner checks, transactions, geometry validation, geodesic area, version conflict handling and Psycopg connections. |
| [Migrations](backend/migrations/versions) | Alembic head is `0010_allow_three_corner_polygons` (`ST_NPoints >= 4` for `>= 3` corners). Existing tables are farmers, sessions, farms, boundaries, seasons, observations, analyses, analysis_observations, analysis_layers, zones, inspections, ai_evaluations, weather_snapshots, alerts, monitoring_checks and validation_samples. Add new revisions for new records. |

Preserve the existing data contract. A farm belongs to one authenticated owner. Its ID survives season changes. A boundary is identified by farm ID and version. The database generates area in m². Display acres by dividing by 4,046.8564224 and hectares by 10,000. GeoJSON uses longitude then latitude in WGS 84, SRID 4326. Leaflet uses latitude then longitude. Convert once. Keep old outlines available to reproduce historical analyses.

## Work by phase

### Phase 0 · Local setup — complete on the development laptop

Prepare Python 3.12, Node, npm, Docker Compose, a project virtual environment and PostgreSQL/PostGIS with dedicated persistent storage. Install backend geo and test extras and locked frontend packages. Keep configuration in the ignored .env. Record design and research assets separately.

**Evidence** — Dependencies installed, Python connected to PostGIS, a projected 100 × 100 square returned 10,000 square units, and the in-memory GeoTIFF check passed. This square tests planar arithmetic. Phase 2 checks farm area independently.

### Phase 1 · Connect the application — implemented locally

- **F01** Serve GET /api/health. Query PostgreSQL then PostGIS. Return 200 on success or a controlled 503 on failure. Hide credentials and raw exceptions.
- **F02** Show checking, connected, unavailable and unknown states in React, with manual retry and automatic refresh. Preserve /status.
- **F03** Create farms and versioned polygon boundaries, owner and GiST indexes, geometry constraints and a deferred active-version reference. Exercise upgrade and rollback on disposable storage.
- **F04** Provide one-command startup and safe shutdown. A fresh local copy and actual database outage passed with 200 → 503 → 200. Record the independent [second-machine check](docs/TESTING.md#second-machine-acceptance) when available.
- **R01** Review the separate research comparison on desktop and mobile. All four archived plots, three views, keyboard, dragging and edge exclusions passed local browser checks.

### Phase 2 · Register farms and measure area — complete locally

- **B01** Register with display name, username and password. Authenticate requests, revoke sessions on logout and scope farm, boundary and season operations to the owner. Save the farm, first outline and first season together.
- **B02** Accept a single exterior polygon with 4–1,000 distinct corners. Close the ring, validate bounds, reject duplicates, intersections and zero area, then calculate geodesic area with PostGIS. Compare against pyproj. Lock the farm for edits, reject stale versions and keep the previous outline.
- **B03** Draw or enter coordinates, correct corners, calculate area, enter crop and sowing date, save, reopen and switch farms. Allow new seasons and historical boundary viewing. See [PHASE2](docs/PHASE2.md).

**Evidence** — 17 backend tests and the production build passed. Desktop and emulated mobile flows saved two farms across reload and sign-in, rejected a crossing outline and denied another account access. The live tile check and unavailable-map fallback passed. These results apply to Phase 2.

### Phase 3 · First real satellite map — complete locally

**User outcome** — Open a saved farm, select a season and date window, request an image, then compare a natural-colour view with NDVI over the identical field. Show acquisition date, source, legend and usable coverage. A single image establishes spatial differences. A claim of decline requires comparable dates.

Recommended implementation order follows. The provider, new schema and analysis routes remain design choices. Confirm availability and terms before integrating a free source.

1. **S01 — Find a usable observation.** Prove retrieval for a public test field using free Sentinel-2 Level-2A surface reflectance. Search by date and field intersection. Deduplicate repeated scenes. Preserve product ID, acquisition time, provider, band assets, scale, offset, quality masks, native resolution and coordinate system. Check actual field coverage even when the whole scene reports little cloud.
2. **S02 — Produce matched layers.** Read the smallest useful raster window. Align blue B2, green B3, red B4 and near-infrared B8 on the same 10 m grid. Apply product calibration exactly once. Align categorical masks using nearest-neighbour resampling. Exclude clouds, shadows, invalid observations and pixels outside the polygon. Create RGB from B4/B3/B2 and NDVI from (B8 − B4) / (B8 + B4). Mask a zero denominator. Preserve raw measurements separately from display colours.
3. **S02 — Account for area.** Weight partial boundary pixels by overlap with the field. Count valid and unknown areas once and reconcile their sum with saved area within a documented tolerance. Report valid fraction, exclusions and resolution. A narrow farm may have few pure pixels. Avoid claiming detail that the imagery cannot resolve.
4. **S03 — Store and protect results.** Add a migration for observations, analyses and their links. Bind each request to owner-checked farm, boundary version, season, date window and algorithm version. Keep acquisition and processing timestamps distinct. Store protected raster paths outside Git. Recheck ownership on every result and layer request. A guessed ID must never expose another farm.
5. **S03 — Expose the job lifecycle.** Proposed POST /api/farms/{farm_id}/analyses returns 202 and an analysis ID. GET /api/analyses/{analysis_id} returns queued, running, ready, partial, no_data or failed. Include coverage, source, dates and protected layer references when available. Distinguish a successful search with no usable pixels from provider failure. Document timeouts, retry behaviour and recovery after restart.
6. **S04 — Build the comparison.** Add Visible, Compare and Inspect to farm details. Synchronize bounds, zoom and slider positions. Use touch and keyboard controls. A selected point should report its measured value or an exclusion reason. Explain greenness in plain language. Provide loading, empty, partial, failed and retry states. Show which historical outline was used if the farm has changed.

**First demo acceptance** — Save and reload a public test field. Verify coordinate order and area. Retrieve a real scene and demonstrate aligned imagery and NDVI with its date. Red reflectance 0.2 and NIR 0.6 must give NDVI 0.5. Cover zero denominator, partial pixels, clouds, all-cloudy results, provider outage and cross-account access. Show an honest unknown state in each affected region. Preserve a redacted evidence record and a deterministic fixture for offline regression checks.

**Evidence** — 21 backend tests (including `test_migrations.py` upgrade/downgrade and `test_phase3.py`), `tsc --noEmit && vite build`, live Earth Search Sentinel-2 retrieval (`S2C_43QDB_20261209_0_L2A`), and desktop + mobile browser verification (`verify_phase2.py` and `verify_phase3.py`) all passed on 18 December 2026.

### Phase 4 · Expand satellite coverage and measurements — next

Build on the Phase 3 observation format. Each source should work independently and report unavailable coverage explicitly.

- **D01** Add NDRE, NDMI, NDWI, EVI and SAVI using the [band definitions](docs/SATELLITES.md). Verify calibration, 10 m versus 20 m inputs and consistent band choices across dates.
- **D02** Compare compatible Sentinel-1 radar acquisitions by viewing geometry and polarisation. Keep radar evidence separate from optical greenness. Wetness, roughness and crop structure can produce similar changes.
- **D03** Check free Resourcesat-2A LISS-IV eligibility and coverage. Import finer detail only when access and terms permit. Record inaccessible products and dates.
- **D04** Check EnMAP archive coverage, usable bands and enough unmixed 30 m pixels before comparing spectral shapes. Preserve the true source resolution.

**Exit** — Demonstrate a success case and missing-data case for each integrated source. Record blocked sources and proceed with supported ones. Claim four-source coverage only after all four pass.

### Phase 5 · Decide where to inspect — planned

- **Z01** Establish a transparent rule baseline using compatible dates, crop stages and boundary versions. Document minimum coverage, age limits, competing evidence and cases where an alert should be withheld. Correlated indices cannot serve as independent confirmations.
- **Z02** Convert evidence into stable, watch, moderate decline, check-first and insufficient-data zones. Clip to the field, preserve disconnected patches and prevent double counting. Keep possible surface water as a separate overlay.
- **Z03** Let a farmer select a patch, see its area, source dates and reason, and get a practical next inspection step. Store visit findings separately from subsequent measurements.

**Exit** — Trace each highlighted patch to its inputs. Remove a source and show a defensible result or insufficient evidence. Reconcile zone areas with total field area. Begin with Sentinel-2 history while additional providers are being evaluated.

### Phase 6 · Evaluate AI and explanations — planned

- **M01** Compare K-Means zones and Isolation Forest anomalies against Phase 5 rules. Record runtime, memory, misses and false alarms where labels permit.
- **M02** Compare local Nemotron and Qwen candidates on the same verified alerts. Check location, dates, values and uncertainty in each language. Supply a template fallback. The assistant summarizes measurements calculated by the application.
- **M03** Evaluate XGBoost only with independent field labels and held-out farms or seasons. Document missing evidence and defer training if necessary.

**Exit** — Record adoption or deferral for each candidate and the reason. Retain rules where models show no benefit. The app must work without a GPU model.

### Phase 7 · Weather, history and monitoring — planned

Can proceed alongside Phase 6 once observations and alert rules exist. **W01** adds attributed weather observations and forecasts with dates, units, location precision and unavailable states. **W02** schedules bounded local checks, caches results, retries transient failures, deduplicates alerts and displays downtime. **W03** shows alerts, visits and later measurements on one timeline.

**Exit** — Processing the same scene twice creates one alert. Offline gaps and last successful check are visible. The map remains usable during weather outages. A completed visit and measured recovery appear as separate events.

### Phase 8 · Complete the farmer experience — planned

**U01** connects Home, My Farm, Alerts, Ask AI and Profile across desktop and mobile. Home identifies where to start. My Farm shows location, evidence and checklist. Alerts explains changes and history. Ask AI answers from recorded evidence. Profile manages language and preferences. Replace design examples with measured data or clear empty states.

**U02** reviews English, Marathi and Hindi with speakers. Verify touch targets, keyboard access, labels alongside colour, voice or read-aloud controls and text fallback. Preserve units, dates and uncertainty in every language.

**Exit** — Observe a new user locating the priority patch, explaining the next action, completing an inspection and changing language. Record whether the ten-second comprehension target was achieved.

### Phase 9 · Validate in the field — planned

**V01** starts with consent and observation planning as early as Phase 2. With permission, sample flagged and typical patches. Record scene date, visit date, crop stage, findings and unknown outcomes. Separate training examples from evaluation farms and seasons. Count false alarms, missed cases and verified stable areas. Exclude unknown outcomes from labelled metrics.

**V02** runs regression, access control, provider outage and laptop resource checks. Retest fixes. **Exit** — Publish sample sizes, error rates, limits and untested claims in a validation report. When observations are inadequate, describe the release as a research prototype and leave effectiveness claims open.

### Phase 10 · Package and demonstrate — planned

**H01** prepares a versioned candidate, clean installation instructions, configuration example, startup and shutdown guide, redacted sample data and an offline fallback. **H02** prepares the architecture diagram, report, slides and demo video. Label live, archived and illustrative material clearly.

**Exit** — A teammate on another machine installs and repeats the demonstration without the original laptop, private records or paid services. Include the Phase 9 findings and known limitations.

## Evidence and continuity

The [Figma inventory](docs/PRODUCT.md) contains illustrative screens. The separate offline comparison in the sibling `Crop Health Monitor Previews` folder uses archived airborne NASA/JPL AVIRIS data from Salinas. Its four plots and 204-band comparison are useful interaction references. They provide no verified disease labels or live satellite results. See [RESEARCH](docs/RESEARCH.md) for the method and limitations.

For local verification, use the project virtual environment and a running development database. The browser runner needs installed Chrome and free web ports. It creates a disposable database and cleans it up. Never run destructive migration or outage checks on private records.

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -q
npm.cmd --prefix frontend run build
.\.venv\Scripts\python.exe verify_phase2.py
```

For the next handoff, record branch and commit, tasks completed, checks actually run, remaining limits and the next concrete step. Keep [ROADMAP](docs/ROADMAP.md), [STATUS](docs/STATUS.md), [CHANGELOG](CHANGELOG.md) and this snapshot consistent. Update [API](docs/API.md), [DATABASE](docs/DATABASE.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [DECISIONS](docs/DECISIONS.md) and [TESTING](docs/TESTING.md) when their contracts change.
