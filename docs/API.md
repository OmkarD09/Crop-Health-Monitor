# API contract

[Team guide](../README.md) · [Data model](DATABASE.md)

**Implemented** — Health, accounts, farms, boundaries, seasons and Sentinel-2 analysis endpoints are live. Vite forwards `/api` unchanged. See the [local OpenAPI schema](http://127.0.0.1:8001/openapi.json) and [Phase 2 implementation](PHASE2.md).

## Accounts and farms

All writes require a permitted loopback Origin. Authenticated writes also require the session's X-CSRF-Token header. Register, sign-in and me responses contain id, username, display_name and csrf_token. The browser session token is issued only in an HttpOnly cookie. Private reads require that cookie.

| Method and path | Behaviour |
|---|---|
| POST /api/auth/register | Accept username, display_name and password. Create account and session, return 201. |
| POST /api/auth/login | Accept username and password. Rotate session, return 200. |
| GET /api/auth/me | Return signed-in profile and CSRF token. |
| POST /api/auth/logout | Revoke session, clear cookie, return 204. |
| POST /api/farms/preview | Accept a GeoJSON Polygon, validate it and return normalized boundary and area_m2 without saving. |
| POST /api/farms | Accept the farm request below, with optional end_date. Save farm, boundary and first season atomically. |
| GET /api/farms | Return items and total. Accept offset (default 0) and limit (default 50, maximum 100). Stable ordering by name and ID. |
| GET /api/farms/{farm_id} | Return id, name, area_m2, boundary_version, boundary and seasons. |
| PUT /api/farms/{farm_id}/boundary | Accept boundary and expected_version. Create a new boundary version. Stale edits return 409. |
| GET /api/farms/{farm_id}/boundaries | Return version, area_m2, valid_from and boundary for each version, newest first. |
| GET /api/farms/{farm_id}/seasons | List the farm's crop seasons, latest sowing date first. |
| POST /api/farms/{farm_id}/seasons | Accept crop, sowing_date and optional end_date. Return 201. Duplicate crop/date returns 409. |
| GET /api/farms/{farm_id}/seasons/{season_id} | Read one season belonging to the owned farm. |

Missing or expired sessions return 401. Another owner's farm ID returns 404. Origin and CSRF failures return 403. Validation returns 422 with field/message pairs and no submitted values. Database failures return a generic 503. Account attempts are limited to 10 per minute per address per process with HTTP 429 and Retry-After.

### Live health check

`GET /api/health` runs a database query followed by a PostGIS version query. The response is uncached and excludes credentials, server details and exception messages.

| HTTP | status | database | postgis |
|---|---|---|---|
| 200 | healthy | connected | available |
| 503 | unhealthy | unavailable | unknown |
| 503 | unhealthy | connected | unavailable |

If the API cannot be reached or returns an unrecognised response, the page marks the API unavailable and both dependencies unknown. A successful check establishes service connectivity only.

### Routes

| Method and path | Expected behaviour | First milestone |
|---|---|---|
| `GET /api/health` | Return 200 when the database and PostGIS respond, 503 otherwise. Omit credentials and raw errors. | F01 |
| `POST /api/farms` | Validate and save a boundary and initial crop. Return 201 with identifier and computed area. | Farms |
| `GET /api/farms` | List the signed-in farmer's farms. A new farmer receives an empty list. | Farms |
| `GET /api/farms/{farm_id}` | Return the saved shape, crop and area to its owner. | Farms |
| `POST /api/farms/{farm_id}/analyses` | Queue Sentinel-2 analysis for `season_id` (optional), `start_date`, `end_date`, and optional `include_hls_fallback`. Return 202 and initial record. | Phase 3 |
| `GET /api/farms/{farm_id}/analyses` | List past and active analyses for an owned farm, newest first. | Phase 3 |
| `GET /api/analyses/{analysis_id}` | Return state (`queued`, `running`, `ready`, `partial`, `no_data`, `failed`), coverage, area reconciliation, `sources`, `sources_status`, `contributing_sources`, `excluded_sources`, `four_source_combined`, exclusions, layer URLs and `available_layers` (`observed_at`, `coverage_fraction`, `quality_note`). | Phase 3 / Map & Satellites |
| `GET /api/analyses/{analysis_id}/layers/{layer_name}.png` | Serve owner-checked PNG overlay (`visible`, `ndvi`, `ndre`, `ndmi`, `ndwi`, `evi`, `savi`, `radar_vh_vv`, `radar_change`, `optical_30m_ndvi`). | Phase 3/4 |
| `GET /api/analyses/{analysis_id}/grid` | Serve owner-checked aligned pixel NDVI values and exclusion status codes. | Phase 3 |
| `GET /api/analyses/{analysis_id}/layers/{layer_name}/grid` | Serve owner-checked inspection grid for a specific optical or radar layer. | Phase 4 |
| `GET /api/analyses/{analysis_id}/zones` | Return clipped non-overlapping priority zones, separate `possible_water` overlay and area reconciliation. | Phase 5 |
| `POST /api/analyses/{analysis_id}/zones` | Recompute priority zones against a chosen `baseline_analysis_id` or `exclude_sources`. | Phase 5 |
| `GET /api/farms/{farm_id}/inspections` | List recorded farmer field visits for an owned farm, newest first. | Phase 5 |
| `POST /api/farms/{farm_id}/inspections` | Save farmer field-walk findings independently of subsequent measurements. | Phase 5 |
| `PATCH /api/inspections/{inspection_id}` | Update `recovery_status` or `follow_up` after later observations. | Phase 5 |
| `POST /api/analyses/{analysis_id}/ml-eval` | Benchmark K-Means & Isolation Forest against Phase 5 rules and evaluate XGBoost gate. | Phase 6 |
| `GET /api/analyses/{analysis_id}/ml-eval` | Read persisted ML benchmark and adoption/deferral report. | Phase 6 |
| `POST /api/analyses/{analysis_id}/ask` | Generate grounded EN/MR/HI explanation comparing template fallback, Nemotron and Qwen. | Phase 6 |
| `GET /api/farms/{farm_id}/ml-readiness` | Report supervised field-label counts vs XGBoost training thresholds. | Phase 6 |
| `GET /api/farms/{farm_id}/weather` | Return attributed Open-Meteo observations/forecasts (`cached`/`unavailable` fallback). | Phase 7 |
| `GET /api/farms/{farm_id}/monitoring` | Return `last_successful_check`, latest check status and visible downtime gaps. | Phase 7 |
| `POST /api/farms/{farm_id}/monitoring/check` | Run a bounded weather/satellite check and deduplicate alerts. | Phase 7 |
| `GET /api/farms/{farm_id}/timeline` | Return deduplicated alerts, completed visits and separate measured recovery events. | Phase 7 |
| `PATCH /api/alerts/{alert_id}/acknowledge` | Acknowledge an owned alert. | Phase 7 |
| `PATCH /api/auth/preferences` | Update signed-in farmer `preferred_language` (`en`/`mr`/`hi`), `large_text`, `read_aloud`, and `alerts_enabled` preferences. | Phase 8 |
| `GET /api/farms/{farm_id}/timeline?lang=` | Accepts optional `lang` (`en`/`mr`/`hi`) to render localized alert/visit/recovery summaries preserving dates, acres and uncertainty. | Phase 8 |
| `PATCH /api/farms/{farm_id}/validation-settings` | Record/update explicit farmer consent (`consent_recorded`) and dataset split (`evaluation`/`training`/`unassigned`). | Phase 9 |
| `GET/POST /api/farms/{farm_id}/validation-samples` | List or log consented ground validation observations (flagged or typical patches, enforcing split & consent guards). | Phase 9 |
| `GET /api/validation/report` | Generate owner-scoped confusion matrix (`unknown` excluded), `research_prototype` classification, limits & laptop telemetry. | Phase 9 |
| `POST /api/hyperspectral/analyze` | Owner-authenticated bounded GeoTIFF + optional ENVI `.hdr` upload running pure-NumPy PCA, K-Means, Isolation Forest, and NDVI/NDRE (`<= 25 MB`, research-only). | Post-Comparison |

## Example farm request

Synthetic geometry for testing only. GeoJSON rings use **longitude first**, then latitude, in decimal degrees. Valid fields accept at least three distinct corners (`3–1,000`; a triangle produces four coordinate pairs when closed). Do not ask a farmer to tap the first point twice.

```json
{
  "name": "Plot A",
  "crop": "cotton",
  "sowing_date": "2026-07-15",
  "boundary": {
    "type": "Polygon",
    "coordinates": [[[75.000, 19.000], [75.001, 19.000], [75.001, 19.001], [75.000, 19.001], [75.000, 19.000]]]
  }
}
```

The server derives the owner from the authenticated session. Client-supplied ownership or area values receive a validation error. The response contains `id`, `name`, `area_m2`, `boundary_version`, the normalized boundary and a seasons array. Convert square metres to acres or hectares only for display. An unclosed exterior ring is accepted and closed by the server.

## Example of an unusable observation

```json
{
  "id": "sample-analysis-01",
  "state": "no_data",
  "coverage_fraction": 0,
  "sources": [
    {"provider": "sentinel-2", "observed_at": null, "reason": "cloud_or_shadow"}
  ],
  "zones": [],
  "advisory": "No clear image was available. Check again after the next observation."
}
```

Proposed states are `queued`, `running`, `ready`, `partial`, `no_data` and `failed`. A partial result has useful evidence with a documented gap. A failed provider request is distinct from a successful search that found no usable imagery.

## Review before implementation

- Use ISO dates for sowing and UTC timestamps for acquisitions. Keep acquisition and processing time separate.
- Validate ranges, coordinate order, closed rings, distinct vertices, nonzero area and self-intersections. Give an actionable 422 error.
- Return 401 for missing authentication on private routes. Do not reveal another farmer's records. Test farm, analysis and layer access together.
- Agree on authentication, layer delivery, job retry semantics and pagination before exposing these endpoints. Treat identifiers above as examples.
