# Phase 9 Validation Report (`V01` & `V02`)

Recorded 18 December 2026 on branch `feature/phase-9-field-validation`.

## Executive Classification

- **Classification:** **Research prototype** (`effectiveness_claims_open = true`)
- **External farmer field sample count:** **0 real farmer trials recorded** (all `V01`/`V02` verification runs to date use synthetic test geometries, local raster fixtures, or public STAC test imagery).
- **Position:** Per Phase 9 exit criteria, agronomic effectiveness, disease/nutrient specificity, yield impact, and true smallholder field false-alarm / miss rates **remain untested and open** until real consenting farms accumulate held-out seasonal ground observations (`>= 5` evaluation farms, `>= 25` known labeled patches, `>= 2` seasons).

---

## `V01` · Field Review & Sampling Infrastructure

Implemented database and API mechanisms to collect honest field ground truth without mixing training examples into test outcomes:

- **Consent enforcement ([0009_field_validation.py](../backend/migrations/versions/0009_field_validation.py), [validation_routes.py](../backend/app/validation_routes.py)):** Farms explicitly track `consent_recorded` and `consented_at`. Saving any record in `validation_samples` fails (`422`) without recorded farmer consent and carries a DB constraint `CHECK (consent_granted = true)`.
- **Train vs. Evaluation isolation:** Every farm declares `split_role` (`evaluation`, `training`, or `unassigned`). Server checks prevent saving a `'training'` observation on an `'evaluation'` farm (and vice-versa). [compute_validation_metrics](../backend/app/validation.py) excludes `'training'` samples from evaluation error rates.
- **Sampling flagged & typical patches:** Supports both `flagged_patch` (`predicted_flagged = true`) and `typical_patch` (`predicted_flagged = false`) records with `scene_date`, `visit_date` (`visit_date >= scene_date`), `crop_stage`, and `ground_outcome`.
- **Honest exclusion of `unknown` outcomes:** Observations tagged `ground_outcome = 'unknown'` are excluded from labeled precision/recall/false-alarm denominators and surfaced separately as `unknown_excluded`.

### Recorded V01 Sample Summary (Pre-Pilot State)

| Metric | Observed Count | Status |
|---|---|---|
| Real external farmer fields validated | `0` (`target >= 5`) | Pending Phase 9 external field visits |
| Real held-out labeled patch outcomes (`TP`/`FP`/`FN`/`TN`) | `0` (`target >= 25`) | Pending real farmer pilot |
| Held-out validation seasons covered | `0` (`target >= 2`) | Pending seasonal harvest cycles |
| Automated synthetic V01 validation tests | `2` pytest cases + `2` viewport Playwright flows | **Passed** |

---

## `V02` · Regression, Access Control, Outages & Laptop Resources

### 1. Automated Regression Matrix ([TESTING.md](TESTING.md))

All automated suites run against isolated PostgreSQL + PostGIS databases and local Vite/FastAPI servers:

| Check Area | Verification Coverage | Latest Result |
|---|---|---|
| Production frontend typecheck & bundle | `npm.cmd --prefix frontend run build` (`tsc --noEmit && vite build`) | **Passed** |
| Full backend suite (Phases 1–11 + `0001`–`0010` migrations) | `.\.venv\Scripts\python.exe -m pytest backend/tests -v` | **43 collected (Phase 2–11)** |
| Map UX, Explore/Add/Edit corners, 3-corner triangle & separated overlays | [verify_map_layers.py](../verify_map_layers.py) (`1366×1000`, `390×844`) | **Passed** |
| Live unmocked satellite integration check (S2/S1 ready, LISS-IV/EnMAP blocked) | [verify_live_satellites.py](../scripts/verify_live_satellites.py) | **Passed (₹0 honest states)** |
| Phase 9 `V01` consent/split/unknown & `V02` resource UI | [verify_phase9.py](../verify_phase9.py) (`1366×1000`, `390×844`) | **Passed** |
| Phase 8 5-tab UX, keyboard nav, `>=44px` touch & EN/MR/HI persistence | [verify_phase8.py](../verify_phase8.py) (`1366×1000`, `390×844`) | **Passed** |
| Phase 7 Open-Meteo weather, dedup alerts & visit/recovery timeline | [verify_phase7.py](../verify_phase7.py) (`1366×1000`, `390×844`) | **Passed** |
| Phase 6 EN/MR/HI template fallback, M01 ML comparison & M03 XGBoost gate | [verify_phase6.py](../verify_phase6.py) (`1366×1000`, `390×844`) | **Passed** |
| Phase 5 disconnected priority zones, water overlay & field visits | [verify_phase5.py](../verify_phase5.py) (`1366×1000`, `390×844`) | **Passed** |
| Phase 4 10 m / 20 m optical indices, Sentinel-1 radar & 4-source status | [verify_phase4.py](../verify_phase4.py) (`1366×1000`, `390×844`) | **Passed** |
| Phase 3 Sentinel-2 STAC clipping, compare slider & `no_data`/failure | [verify_phase3.py](../verify_phase3.py) (`1366×1000`, `390×844`) | **Passed** |
| Phase 2 accounts, geometry validation, winding, boundary history & seasons | [verify_phase2.py](../verify_phase2.py) (`1366×1000`, `390×844`, `1366×900`) | **Passed** |

### 2. Access Control & Outage Scenarios Verified

- **Cross-owner isolation (`401`/`404`):** Verified across `/api/farms`, `/api/analyses`, protected PNG layers/grids, `/zones`, `/inspections`, `/alerts`, `/timeline?lang=`, `/validation-settings`, and `/validation-samples`.
- **CSRF & origin enforcement (`403`):** Enforced on all session state mutations including `PATCH /api/auth/preferences` and `PATCH /api/farms/{id}/validation-settings`.
- **Outage degradation (`503` / `unavailable` / `template_fallback`):**
  - Database/PostGIS unreachable -> HTTP `503` with sanitized JSON (`test_health.py`, `browser.mjs`).
  - Earth Search / all-cloudy search -> `no_data` / `failed` without guessing healthy pixels (`test_phase3.py`, `phase3.mjs`).
  - Open-Meteo unreachable -> cached snapshot or `unavailable`, leaving maps and field visits functional (`test_phase7.py`).
  - Local Ollama/GPU unreachable -> deterministic grounded template fallback (`test_phase6.py`, `phase6.mjs`).

### 3. Laptop Resource Measurements ([scripts/run_v02_benchmark.py](../scripts/run_v02_benchmark.py))

Measured directly on the development laptop (`16` logical CPU cores, Windows 11, PostgreSQL/PostGIS `3.7.0` in Docker, CPU-only path, no GPU required):

| Measurement | Observed Value | Hardware Budget Context |
|---|---|---|
| Python worker process RSS / Peak RSS | `116.14 MB` / `116.14 MB` | `< 0.5%` of 24 GB laptop RAM |
| Python traced heap (`tracemalloc` active / peak) | `2,359.8 KB` / `2,549.2 KB` | Small raster windows stay well bounded |
| PostgreSQL ping / PostGIS version query | `1.24 ms` / `8.65 ms` | Sub-10 ms spatial DB round-trip |
| 64×64 optical index compute (NDVI, NDWI, EVI, SAVI) | `0.60 ms` | CPU-only NumPy |
| K-Means (`k=4`, 1,600 valid pixels) | `5.64 ms` | CPU-only |
| Isolation Forest (64 trees, 1,600 valid pixels) | `427.90 ms` | CPU-only |
| GPU requirement | `false` (`0` VRAM required) | Full app runs cleanly within CPU & 6 GB GPU limit |

---

## Known Limitations & Untested Claims

1. **No real farmer field labels accumulated yet:** All confusion-matrix and timeline checks used synthetic fixtures and public STAC test geometry. Precision, false-alarm rate, and miss rate on real smallholder plots remain open.
2. **Spatial resolution boundary effects:** 10 m / 20 m Sentinel-2 pixels mix narrow plot edges (< 10 m) and intercropped fields.
3. **Cloud & radar ambiguity:** Optical trends wait on cloud-free gaps; Sentinel-1 backscatter (`VH/VV`, `ΔVH`) reflects moisture, roughness, and structure simultaneously rather than isolated crop stress.
4. **Credential-gated sensors (`blocked` at ₹0):** Resourcesat-2A LISS-IV (5.8 m) and EnMAP (30 m) asset download/clip pipelines are implemented and tested via HTTP mocks, but live downloads remain `blocked` at ₹0 without official credentials (EnMAP also needs `METADATA.XML` wavelength calibration once live files are accessible). `four_source_combined` stays `false` until all four real pipelines succeed.
5. **Unmeasured human & external factors:** Real-farm accuracy validation, unfamiliar-farmer 10-second comprehension timing, physical second-machine setup verification (`F04`), and final live team demonstration remain open prior to field rollout.
