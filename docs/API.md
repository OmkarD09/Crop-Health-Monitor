# Proposed API contract

[Team guide](../README.md) · [Data model](DATABASE.md)

**Implemented** — Only the health route is live. Vite forwards `/api` unchanged. The remaining routes are proposals. See the [local OpenAPI schema](http://127.0.0.1:8001/openapi.json).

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
| `POST /api/farms/{farm_id}/analyses` | Request processing for a date range. Return 202 and an analysis ID. | First satellite |
| `GET /api/analyses/{analysis_id}` | Return processing state, evidence and coverage when available. | First analysis |

## Example farm request

Synthetic geometry for testing only. GeoJSON rings use **longitude first**, then latitude, in decimal degrees. Four distinct corners produce five coordinate pairs because the final pair closes the ring. Do not ask a farmer to tap the first point twice.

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

The server derives the owner from the authenticated session. Reject client-supplied ownership or area values with a validation error. Return `id`, `area_m2`, `boundary_version` and the saved values. Convert square metres to acres or hectares only for display.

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
