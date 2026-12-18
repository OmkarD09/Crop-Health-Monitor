# Decision log

[Team guide](../README.md) · Baseline recorded 17 December 2026

| ID | State | Choice and reason | Consequence or review point |
|---|---|---|---|
| D01 | Agreed | Keep the new student project separate from the earlier CropMonitor code and database. | Prior results can inform tests. Reproduce them independently here. |
| D02 | Agreed | Limit additional spend to ₹0. Prefer open data and local tools. | No paid imagery, metered endpoints or paid trials. Check access terms for each selected product. |
| D03 | Implemented in setup | Use Docker Compose for a localhost PostgreSQL/PostGIS instance. | Isolates the project from a pre-existing installation. Preserve the project volume and password. |
| D04 | Prototyped | Start with five farmer tabs and practical inspection advice. | Technical details are optional. Review language and accessibility with farmers. |
| D05 | Proposed | Prove a complete Sentinel-2 workflow before integrating the remaining sources. | The first milestone does not depend on simultaneous coverage. Revisit once basic measurements are verified. |
| D06 | Proposed | Use explicit rules and measured changes first. Evaluate models against field observations. | No diagnostic claims or unvalidated confidence percentages. No local assistant has been selected or installed for this app. |
| D07 | Experiment only | Use open airborne hyperspectral data to study the visible-versus-spectral interaction. | Keep the demonstration separate from satellite coverage and field validation claims. |
| D08 | Implemented 17 Dec 2026 · Codex | Use a short-lived connection per health check so the next request can recover after a database restart. Test PostgreSQL before PostGIS to distinguish a failed extension from an unreachable database. | Revisit pooling under concurrent farm workloads. The page reports unknown when a dependency cannot be checked. |
| D09 | Implemented 17 Dec 2026 · Codex | Use a deferred active-boundary reference and database-generated geodesic area to preserve rollback consistency and prevent client-supplied area. | Phase 2 must save both rows atomically and link owner IDs to authenticated farmers. Review permissions before real data. |
| D10 | Implemented 18 Dec 2026 · Phase 3 | Retrieve Sentinel-2 L2A via Earth Search STAC, apply STAC `raster:bands` calibration once (when GeoTIFF tags are identity), resample 20 m `SCL` nearest-neighbour, reconcile partial pixel overlap against saved field area, and store protected PNG/grid outputs under ignored `data/analyses/`. | Revisit when adding Sentinel-1/Resourcesat-2A/EnMAP or queuing across worker processes in Phase 4+. |
| D11 | Implemented 18 Dec 2026 · Phase 5 | Partition every field polygon into mutually exclusive clipped `zones` (`check_first`, `moderate_decline`, `watch`, `stable`, `insufficient_data`) keeping `possible_water` as `is_overlay=true`, and store farmer visits with `ON DELETE SET NULL` on `analysis_id` and separate `recovery_status`. | Revisit thresholds when field-validated observations accumulate in Phase 9. |
| D12 | Implemented 18 Dec 2026 · Phase 6 | Retain Phase 5 rules over K-Means/Isolation Forest for alerting; adopt deterministic EN/MR/HI template fallback with strict grounding verification for optional Nemotron/Qwen Ollama candidates; defer XGBoost until >= 5 farms, 25 labeled visits and 2 seasons exist. | Revisit once Phase 9 field labels reach threshold or local Ollama models are benchmarked on field trials. |
| D13 | Implemented 18 Dec 2026 · Phase 7 | Query Open-Meteo with rounded 2-decimal farm centroids (~1.1 km privacy, ~11 km grid attribution), cache snapshots in PostgreSQL for offline fallback, deduplicate alerts via `UNIQUE (farm_id, dedup_key)`, and record `recovery_recorded_at` separately from `visited_at`. | Revisit scheduler cadence and push/SMS delivery once public deployment and farmer pilot begin. |

## Adding a decision

Phase 2 decisions were implemented by Codex on 17 December 2026. Use local usernames and passwords with expiring server sessions, owner-scoped queries and session CSRF tokens. A username avoids requiring email/SMS delivery for the local prototype. Password recovery and public deployment remain separate work. Geometry accepts one exterior ring, closes it automatically and uses PostGIS geodesic area. Boundary edits preserve earlier versions and require the expected version to prevent overwriting a concurrent change. See [Phase 2](PHASE2.md) for implementation details and source guidance. Revisit these choices before a public pilot.

Give each decision an ID, date, owner, status, alternatives considered, reason, consequence and a condition for revisiting it. If a later decision supersedes one above, keep the old entry and link the replacement. Use a separate note for a decision that needs benchmark results or detailed trade-offs.
