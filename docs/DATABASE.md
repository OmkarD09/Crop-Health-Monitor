# Database design

[Team guide](../README.md) · [API proposal](API.md)

**Running today** — PostgreSQL and PostGIS in the `db` Compose service. The database and local development role are named `crop_monitor`. Host port 55432 maps to container port 5432. The project volume is `farmdb`.

## Initial schema

[Migration 0001_farms](../backend/migrations/versions/0001_farms.py) creates `farms` and `boundaries`. Write the farm and its first boundary in the same transaction. A deferred composite foreign key checks the active version against that farm at commit. Changing the active version preserves earlier rows. The database generates geodesic area in square metres, checks polygon validity and coordinate bounds, and indexes owners and outlines.

`owner_id` is a required UUID referencing the farmer table after [migration 0002_accounts](../backend/migrations/versions/0002_accounts.py). That migration adds farmers, sessions and seasons. [Migration 0003_analyses](../backend/migrations/versions/0003_analyses.py) adds `observations`, `analyses` and `analysis_observations`; [0004_multi_source](../backend/migrations/versions/0004_multi_source.py) adds `analysis_layers` and `sources_status`; [0005_zones_and_inspections](../backend/migrations/versions/0005_zones_and_inspections.py) adds `zones` (MultiPolygon, GiST-indexed) and `inspections` (`ON DELETE SET NULL` on `analysis_id` to preserve visit history); [0006_ai_evaluations](../backend/migrations/versions/0006_ai_evaluations.py) adds `ai_evaluations` for M01–M03 evaluation logs; [0007_weather_monitoring_alerts](../backend/migrations/versions/0007_weather_monitoring_alerts.py) adds `weather_snapshots`, `alerts` (unique per `(farm_id, dedup_key)`), `monitoring_checks` and `inspections.recovery_recorded_at`; [0008_farmer_preferences](../backend/migrations/versions/0008_farmer_preferences.py) adds `preferred_language` (`en`/`mr`/`hi`), `large_text`, `read_aloud` and `alerts_enabled` on `farmers`; [0009_field_validation](../backend/migrations/versions/0009_field_validation.py) adds `split_role` and `consent_recorded` on `farms` plus `validation_samples` (`CHECK (consent_granted = true)`); and [0010_allow_three_corner_polygons](../backend/migrations/versions/0010_allow_three_corner_polygons.py) updates the `boundaries.valid_outline` check constraint from `ST_NPoints(ST_ExteriorRing(polygon)) >= 5` to `>= 4` so validated 3-corner triangle fields save cleanly. The [Phase 2 guide](PHASE2.md) explains the earlier schema and migration decisions. Inspect the applied revision with `.\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini current`. Only the disposable database test should exercise rollback.

## Proposed records

| Record | Important fields | Relationship or invariant |
|---|---|---|
| Farmer | id, preferred language, created time | A farm has one owner for the first version. Keep authentication separate from display data. |
| Farm | id, owner ID, name, active boundary version | Unique ID remains stable across seasons. |
| Boundary | farm ID, version, polygon, area in m², valid from | Unique farm and version. Keep historical outlines for reproducible results. |
| Season | id, farm ID, crop, sowing date, optional end date | Avoid comparing unrelated crops or seasons as one series. |
| Observation | id, provider, product, scene ID, acquired time, native resolution, quality metadata | Identify a source scene independently of each farm. |
| Analysis | id, boundary version, season ID, state, algorithm version, run time, coverage | Link to input observations through an analysis–observation table. |
| Zone | analysis ID, class, geometry, area in m², evidence | Use multipolygons when a class has disconnected patches. |
| Inspection | id, analysis ID, farmer ID, time, findings, follow-up | Preserve a visit even if the next image is missing. |

## Geographic rules

Use WGS 84 geometry with SRID 4326 for storage and interchange. Convert Leaflet's latitude/longitude pairs exactly once at the GeoJSON boundary. Check geometry validity before persisting. Add a GiST index on outlines and an index on owner IDs. Store a geodesic area in square metres. For example, with the proposed column name the expression would be `ST_Area(boundary::geography)`.

One hectare is 10,000 m² and one acre is 4,046.8564224 m². Preserve full precision internally. Intersect classified regions with the actual farm polygon. Count every component once. Keep missing coverage separate so the sum of mapped and unobserved areas reconciles with the field.

## Migration and privacy checklist

1. Model the first farm and boundary records. Review ID generation, data retention and ownership with the team.
2. Configure Alembic and test the migration on a throwaway database with PostGIS enabled. Confirm constraints, indexes and a rollback path before using real data.
3. Test a second owner, a self-crossing boundary, a disconnected zone and a changed boundary. Old analyses must remain associated with the old geometry.
4. Keep secrets and raw coordinates out of logs, pull requests and notifications. Restrict raster access to the same owner as the farm. Define retention, backup and deletion behaviour before collecting real farmer records.

Keep local database credentials out of source control. Never repurpose or delete a pre-existing PostgreSQL data directory to fix this project.
