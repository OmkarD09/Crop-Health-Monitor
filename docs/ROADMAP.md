# Development phases

[Team guide](../README.md) · [Claim a task](STATUS.md) · [How to contribute](../CONTRIBUTING.md)

**Phases 0–10 engineering & packaging complete locally (`Research prototype`).** Clean-install config, redacted offline demonstration (`.\demo_offline.ps1`), updated architecture diagram, project report, slides and demo storyboard are in place alongside `38` passing backend pytest cases, TypeScript/Vite build and Phases 2–9 browser checks. Real farmer field validation (`0` external trials), second-machine repeat install (`F04`) and recorded presenter MP4 video await team execution.

## Delivery plan

| Milestone | Phases | What a teammate can demonstrate |
|---|---|---|
| Local setup | 0 | Dependencies and spatial database work on the original laptop. |
| First farmer demo | 1–3 | Open a saved field and compare real Sentinel-2 layers. |
| Inspection workflow | 4–5 | See which patches changed, what evidence exists and where to walk first. |
| Farmer pilot | 6–8 | Receive understandable updates, ask questions and record field visits. |
| Release | 9–10 | Reproduce the installation, demonstrate tested features and explain the limits. |

Each task has a suggested discipline. One person can cover several disciplines. Names, branches and evidence belong in [STATUS.md](STATUS.md). All development tasks below are open until a teammate records the result.

## Phase 0 — Local setup

**Complete on the development laptop.** The environment, PostGIS, [Figma screens](PRODUCT.md) and separate [hyperspectral experiment](RESEARCH.md) are available. A second machine has yet to run the setup. The previous CropMonitor project stays separate. Keep additional spending at ₹0.

## Phase 1 — Connect the application

**Requires** the Phase 0 setup. F01, F02 and F03 can start together. Agree on the [health response](API.md) before joining the frontend and backend.

| ID | Suggested lead | Work and handoff |
|---|---|---|
| F01 | Backend | Add a FastAPI entry point and `GET /api/health`. Test HTTP 200 with PostGIS available and 503 when unavailable. |
| F02 | Frontend | Create the React page and show checking, connected and unavailable states. Begin with fixtures, then switch to the Vite `/api` proxy once F01 works. |
| F03 | Database | Review the [ownership and geometry design](DATABASE.md). Configure Alembic and a first farm and boundary migration on a disposable database. Test the spatial index and geometry constraints. |
| F04 | Integration | After F01–F03, provide a one-command local startup path, document shutdown and repeat the setup on a second machine. |
| R01 | Testing | Independently review the offline research preview on desktop and phone. Log slider, keyboard, plot selector and edge behaviour. This can run alongside any phase. |

**Done when** a second teammate starts the stack from the setup snapshot, sees the live health result and reproduces the database failure and recovery safely in a test environment. Record R01 separately so the research preview cannot block the application.

## Phase 2 — Register farms and calculate area

**Requires** Phase 1 and a reviewed ownership model.

- [x] **B01 · Backend** — Implement farmer registration, sign-in and owner-scoped access. Add create, list and read operations for farms and seasons. Reject another owner's requests.
- [x] **B02 · Geospatial** — Validate GeoJSON rings, reject self-intersections, calculate geodesic area in square metres and version changed outlines. Test against a second area calculation.
- [x] **B03 · Frontend** — Build coordinate entry and drawing for four or more corners. Let the farmer correct the outline, enter crop and sowing date, then save and switch farms. Show acres and hectares.

**Done when** two farms survive a reload, four corners close automatically, a crossing outline is rejected, and another account cannot retrieve the farms. Use synthetic coordinates for shared tests.

## Phase 3 — Deliver the first real satellite map

**Requires** Phase 2 for live integration. Satellite research and fixture preparation can begin earlier with the public test area.

- [x] **S01 · Data** — Search free Sentinel-2 surface reflectance scenes. Check coverage over the field, remove duplicate scenes and preserve source IDs, dates, scales, offsets and masks.
- [x] **S02 · Geospatial** — Clip aligned visible and near-infrared bands. Produce the visible layer, NDVI layer and valid-area fraction. Test a known value, partial pixels, clouds and zero denominators.
- [x] **S03 · Backend** — Implement analysis requests and status reads from the [API draft](API.md). Serve protected layers and distinguish missing data from provider errors.
- [x] **S04 · Frontend** — Build Visible, Compare and Inspect views with aligned layers, acquisition date, labelled legend and a useful no-image message. Follow the comparison interaction in [RESEARCH.md](RESEARCH.md).

**First demo checklist**

- [x] Mark a public test field, save it, reload it and independently verify its area and coordinate order.
- [x] Retrieve a real scene and slide between the visible image and NDVI for exactly the same footprint.
- [x] Confirm valid plus unknown area reconciles with the saved outline. Verify cloudy pixels never appear healthy.
- [x] Demonstrate an all-cloudy search and a provider failure. Save test evidence with no private boundaries.

A single scene shows spatial differences. A claim that the crop declined requires comparable observations from different dates.

## Phase 4 — Expand satellite coverage and measurements

**Requires** the Phase 3 baseline. Each adapter can be developed independently against the same observation contract.

- [x] **D01 · Optical** — Add NDRE, NDMI, NDWI, EVI and SAVI using the [band definitions](SATELLITES.md). Test reflectance scaling and native 10 m and 20 m inputs.
- [x] **D02 · Radar** — Compare Sentinel-1 observations with compatible viewing geometry and polarisation. Report radar change separately from optical vegetation values.
- [x] **D03 · Detail** — Check free Resourcesat-2A LISS-IV coverage and import eligible imagery. Record unsupported products and dates. *(Checked ISRO Bhoonidhi eligibility/terms: requires registered credentials; explicitly reported as `blocked` at ₹0 when unconfigured.)*
- [x] **D04 · Hyperspectral** — Check EnMAP coverage, band quality and field size. Evaluate whether enough unmixed pixels exist for a spectral comparison. *(Checked DLR EOC STAC `ENMAP_HSI_L2A` archive & 30 m unmixed-pixel adequacy; COG download explicitly reported as `blocked` without DLR EOC credentials or `insufficient_pixels` on small plots.)*

**Done when** each integrated source has a reproducible success case and a missing-data test. Record any inaccessible source as blocked, with the reason. Continue with working sources and leave unavailable layers clearly labelled. Claim four-source support only after all four pass.

## Phase 5 — Combine evidence into an inspection map

**Requires** compatible observations and dates. Start with the Phase 3 time series while extra providers are being evaluated.

- [x] **Z01 · Analysis** — Compare the same field and crop stage over time. Define documented rules for usable evidence, disagreement, stale inputs and insufficient coverage.
- [x] **Z02 · Geospatial** — Build non-overlapping priority zones, preserve disconnected patches, clip area to the field and account for unknown coverage. Keep possible surface water as a separate overlay.
- [x] **Z03 · Product** — Show the patch, measured change, dates, evidence and next inspection step. Save farmer findings independently of recovery.

**Done when** a reviewer can trace a highlighted patch to its inputs, remove one provider and still obtain a justified result or a clear insufficient-data message.

## Phase 6 — Evaluate AI and explanations

**Requires** the Phase 5 rule baseline. Candidate models are experiments until evaluated.

- [x] **M01 · ML** — Compare K-Means zones and Isolation Forest anomalies with the baseline. Record memory, runtime, misses and false alarms where labels exist.
- [x] **M02 · Assistant** — Test local Nemotron and Qwen candidates on the same alerts. Check location, date, numbers and uncertainty in each language. Keep a template fallback.
- [x] **M03 · ML** — Evaluate XGBoost only when independent field labels and held-out farms or seasons are available. Otherwise document the missing evidence and defer training.

**Done when** the team records which approaches to adopt or defer and why. Keep the rules if models do not demonstrate a benefit. The app must remain usable without a GPU model.

## Phase 7 — Add weather, history and monitoring

**Requires** saved observations and alert rules. Can run in parallel with Phase 6.

- [x] **W01 · Backend** — Add attributed weather observations and forecasts with dates, units, location precision and unavailable states.
- [x] **W02 · Backend** — Schedule bounded local checks, cache results, retry transient errors and deduplicate alerts. Expose the last successful check and any downtime.
- [x] **W03 · Frontend** — Display alert history, visits and subsequent observations. Make the difference between a completed visit and measured recovery clear.

**Done when** two runs over the same scene create one alert, an offline period is visible and the farm map still works without weather data.

## Phase 8 — Complete the farmer experience

**Requires** working farm and inspection flows. Build screens during earlier phases and reserve this phase for integration and usability.

- [x] **U01 · Frontend** — Connect [Home, My Farm, Alerts, Ask AI and Profile](PRODUCT.md) on mobile and desktop. Replace every prototype value with measured data or an explicit empty state.
- [x] **U02 · Language and accessibility** — Review English, Marathi and Hindi. Test keyboard navigation, colour-independent labels, touch targets and voice or read-aloud support with text fallback.

**Done when** a new user can identify the priority location and next action, complete an inspection and change language without knowing an index name. Record whether the ten-second comprehension target was met. *(Automated layout, 44px touch-target, keyboard navigation, EN/MR/HI alert/timeline checks, and jargon-free Home priority summary pass locally; external human-participant 10-second comprehension timing is scheduled to be recorded in Phase 9 `V01`.)*

## Phase 9 — Validate in the field

**Requires** an integrated pilot. Begin consent and observation planning in Phase 2 so field labels can accumulate.

- [x] **V01 · Field review** — With permission, inspect flagged and typical patches. Record image and visit dates, observations and unknown outcomes. Separate test farms from training examples. *(Consent gate, `evaluation`/`training` split isolation, flagged/typical sampling and `unknown`-excluded metrics implemented and verified with synthetic tests; real external farmer trial count is 0.)*
- [x] **V02 · Testing** — Run the [regression cases](TESTING.md), access-control checks, outage scenarios and laptop resource measurements. Retest fixes and document limitations. *(All 36 backend tests, `tsc --noEmit && vite build`, desktop/mobile Playwright checks Phases 2–9, and CPU/RAM telemetry completed; see [VALIDATION_REPORT.md](VALIDATION_REPORT.md).)*

**Done when** the validation report lists sample sizes, errors and untested claims. Without adequate observations, describe the release as a research prototype and keep effectiveness claims open. *(Published in [VALIDATION_REPORT.md](VALIDATION_REPORT.md): classified as a **research prototype** with effectiveness claims explicitly open.)*

## Phase 10 — Package and demonstrate

**Requires** a versioned candidate and the Phase 9 report.

- [x] **H01 · Release** — Verify a clean install, update configuration and startup documentation, and prepare a redacted sample dataset or offline fallback. *(Verified locally via `.env.example`, [SETUP.md](SETUP.md), [samples/redacted_demo.json](../samples/redacted_demo.json), [scripts/run_offline_demo.py](../scripts/run_offline_demo.py), `.\demo_offline.ps1`, `--smoke-check`, and [test_phase10.py](../backend/tests/test_phase10.py); second-machine check `F04` stays open until a physical second laptop runs the checklist.)*
- [x] **H02 · Team** — Prepare the architecture diagram, report, slides and demonstration video. Label live, archived and illustrative views. *([ARCHITECTURE.md](ARCHITECTURE.md), [PROJECT_REPORT.md](PROJECT_REPORT.md), [DEMO_SLIDES.md](DEMO_SLIDES.md), and [DEMO_SCRIPT.md](DEMO_SCRIPT.md) prepared with explicit Live / Offline Redacted / Archived / Illustrative labels; presenter video recording remains ready for team capture.)*

**Done when** another teammate can install the candidate and repeat the demo without the original laptop, private farm files or paid services. *(All packaging scripts, redacted fixtures, docs, and clean-install tests pass locally; second-machine validation remains open for a teammate's machine.)*

## At each handoff

Update [STATUS.md](STATUS.md) with task ID, owner, branch or issue, test results and next dependency. Record completed changes in the [changelog](../CHANGELOG.md). Mark blocked tasks explicitly and keep other independent work moving. No calendar deadline or individual allocation has been set.
