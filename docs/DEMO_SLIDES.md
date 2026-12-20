---
marp: true
paginate: true
---

# Crop Health Monitor

**Answering “Where should I walk first, and what should I look for?”**

Student Prototype · Phases 0–10 Complete Locally · ₹0 Additional Spend

*View Label: Title Slide (Illustrative Summary)*

---

## 1. Problem & Farmer Focus

- Smallholder plots suffer uneven soil moisture, drainage, and canopy stress long before symptoms spread across a whole field.
- Existing tools often rely on raw spectral acronyms (`NDVI`/`NDRE`) or hide cloud cover behind interpolated green maps.
- **Our design rule:** never treat missing/cloudy areas as healthy, separate a **field visit** from **later recovery**, and avoid diagnostic disease claims.

---

## 2. Live 5-Tab Farmer Experience (`U01`–`U02`)

*View Label: Live UI Architecture*

1. **Home** — Sub-10s priority patch card, stale-image notice (`> 14d`), local weather context & read-aloud transcript.
2. **My Farm** — Field outline versions, seasons, Visible/Compare/Inspect layers, clipped zones & field-walk checklist.
3. **Alerts** — Attributed Open-Meteo context, monitoring downtime health, deduplicated alerts & visit/recovery timeline.
4. **Ask AI** — Grounded EN/MR/HI explanations without GPU requirement + voice fallback.
5. **Profile** — Persisted language (`English` / `मराठी` / `हिन्दी`), large text, speech toggles & `V01`/`V02` prototype report.

---

## 3. Satellite Evidence & Cloud Honesty

*View Label: Live Pipeline (Earth Search S2 + Planetary Computer S1)*

- Single calibration pass, nearest-neighbour 20 m `SCL` masking, and exact fractional pixel weighting reconciled against PostGIS geodesic field area.
- Supported optical indices at native grid resolution: `NDVI`, `NDWI`, `EVI`, `SAVI` (10 m) and `NDRE`, `NDMI` (20 m).
- Sentinel-1 RTC radar (`VH/VV` dB, `ΔVH` dB) continues reporting structural/moisture shifts during cloudy optical weeks.
- Resourcesat-2A LISS-IV (5.8 m) and EnMAP (30 m) cleanly report `blocked` without institutional credentials at ₹0 budget.

---

## 4. Non-Overlapping Priority Zones & Ground Visits

*View Label: Live Rules Engine (Phase 5)*

- Temporal rules enforce `>= 50%` valid field coverage, `3–45` day gaps, matching boundary versions, and anti-correlated index safeguards.
- Disconnected `check_first`, `moderate_decline`, `watch`, `stable`, and `insufficient_data` MultiPolygons prevent double counting; `possible_water` remains a separate toggleable overlay.
- Field visits (`ON DELETE SET NULL`) stay preserved if analyses are regenerated and track `recovery_status` separately (`recovery_recorded_at`).

---

## 5. Grounded AI & Honest Deferral (`M01`–`M03`)

*View Label: Live Evaluation Module*

- Benchmarked **K-Means (`k=4`)** & **Isolation Forest** vs rules: rules retained when unsupervised anomalies inflate false alarms.
- **Ask AI** enforces strict date, location, uncertainty, and numeric grounding across **EN / MR / HI** with zero-GPU deterministic fallback templates.
- **XGBoost (`M03`)** explicitly returns `Training deferred` until held-out labeled farms (`>= 5`), visits (`>= 25`), and seasons (`>= 2`) accumulate.

---

## 6. Attributed Weather & Deduplicated Monitoring

*View Label: Live Monitoring & Cache (Phase 7)*

- Queries **Open-Meteo** using `2`-decimal rounded centroids (`~1.1 km` privacy, `~11 km` grid attribution), caching 60 minutes locally with explicit `unavailable` fallback so maps never freeze offline.
- `UNIQUE (farm_id, dedup_key)` prevents duplicate alert spam when scenes rerun.
- Monitoring status exposes `last_successful_check` and visible outage/downtime gaps.

---

## 7. Accessibility & Multilingual Inclusion (`U02`)

*View Label: Live Accessibility Controls*

- Full English, Marathi (`मराठी`), and Hindi (`हिन्दी`) UI + localized alert/timeline endpoints preserving dates, acres, uncertainty, and action steps.
- WAI-ARIA `tablist` keyboard navigation, colour-independent geometric symbols alongside swatches, `>= 44px` tap targets on desktop (`1366×1000`) & mobile (`390×844`), and large-text scaling.
- Web Speech read-aloud & voice input degrade cleanly to permanent readable transcripts.

---

## 8. Validation Infrastructure & Laptop Telemetry (`V01`–`V02`)

*View Label: Live Validation Report (`docs/VALIDATION_REPORT.md`)*

- Enforces farm consent (`consent_recorded = true`) and strict `evaluation` vs `training` separation before saving ground truth; excludes `unknown` outcomes from error rates.
- **Laptop Benchmark (`16` cores CPU-only):** `116.14 MB` RSS, `1.24 ms` DB ping, `8.65 ms` PostGIS query, `0.60 ms` optical layers, `5.64 ms` K-Means, `0` GPU required.
- **Automated Suite:** `tsc --noEmit && vite build`, backend pytest suite, and Phases 2–9 Playwright desktop/mobile checks all passing.

---

## 9. Release Honesty & Provenance Labels

| Label | Material in Repo | Effectiveness Claim Status |
|---|---|---|
| **Live App & Tests** | PostGIS + FastAPI + React + Playwright Phases 2–9 | Passes technical integration & outage tests |
| **Offline Redacted Demo** | `samples/redacted_demo.json` + `.\demo_offline.ps1` | Synthetic non-diagnostic fixture |
| **Archived Preview** | `Crop Health Monitor Previews` (NASA AVIRIS Salinas) | Interaction study only |
| **Illustrative Prototype** | Figma wireframes | Early UI concept |
| **Real Field Trials** | `0` external consenting farmer fields yet | **Research prototype — claims remain open** |
