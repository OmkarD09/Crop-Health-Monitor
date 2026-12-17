# Testing and field validation

[Team guide](../README.md) · [Setup checks](SETUP.md) · [Research baseline](RESEARCH.md)

## Checks that work now

Run the dependency and database commands in [SETUP.md](SETUP.md) first. Run this read-only smoke test from the repository root. It checks Python access through the mapped host port and a temporary, in-memory raster.

```powershell
@'
from dotenv import dotenv_values
import numpy as np
import psycopg
from rasterio.io import MemoryFile
from rasterio.transform import from_origin

env = dotenv_values(".env")
with psycopg.connect(host="127.0.0.1", port=int(env.get("DB_PORT", "55432")),
                     dbname="crop_monitor", user="crop_monitor",
                     password=env["POSTGRES_PASSWORD"], connect_timeout=5) as conn:
    assert conn.execute("SELECT ST_Area(ST_MakeEnvelope(0,0,100,100,3857))").fetchone()[0] == 10000
with MemoryFile() as mem:
    with mem.open(driver="GTiff", height=2, width=2, count=1, dtype="uint8",
                  transform=from_origin(100, 200, 10, 10), crs="EPSG:32643") as dst:
        dst.write(np.ones((2, 2), dtype="uint8"), 1)
    with mem.open() as src:
        assert src.read(1).sum() == 4
print("Local PostGIS and GeoTIFF checks passed")
'@ | .\.venv\Scripts\python.exe -B -
```

## Phase 1 checks

The full Phase 2 commands and coverage are documented in [Phase 2 verification](PHASE2.md#verification). The status page is now at /status. The existing health browser suite continues to exercise that page.

Run the following from the project root after [startup](SETUP.md). The migration test creates a randomly named temporary database on the local Compose instance and removes only that database. The local role must be able to create databases and enable PostGIS. Use the development instance with synthetic data.

```powershell
.\.venv\Scripts\python.exe -m pytest -q backend/tests
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend test
npm.cmd --prefix frontend test -- --preview
```

Browser checks use installed Chrome through Playwright. For Edge, set `$env:BROWSER_CHANNEL = "msedge"` in the test terminal. The last command needs the separate [preview](RESEARCH.md). Screenshots are written under the ignored `frontend/test-results` folder. The regular dashboard tests simulate API and PostGIS failures in the test browser. The following procedure exercises a real database outage.

### Second-machine acceptance

1. On a second computer, extract the Phase 1 handoff. Use a fresh development database and follow [Setup](SETUP.md). Keep the startup terminal open. Confirm four healthy services and run the test commands above.
2. From another terminal in the project root, verify `docker compose ps` identifies your isolated test database. Only interrupt a disposable test instance. Run the following block to test failure and automatically request recovery.

```powershell
try {
    docker compose stop db
    if ($LASTEXITCODE) { throw "Test database did not stop" }
    npm.cmd --prefix frontend test -- --outage
    if ($LASTEXITCODE) { throw "Outage checks failed" }
} finally {
    docker compose up -d --wait db
}
npm.cmd --prefix frontend test
```

3. The proxy must return HTTP 503 during the outage. The page should report a connected API, unavailable database and unknown PostGIS. After restart, use **Check again** on the original page. Confirm HTTP 200 and all services available without restarting the web servers.
4. Run `.\stop.ps1`, confirm both ports close and `docker compose ps` has no running db service. Record the machine, tester, snapshot and results in [Status](STATUS.md). Keep credentials out of screenshots.

## Regression cases to add with implementation

| Area | Input or failure | Expected result |
|---|---|---|
| Health | Database is unreachable | Controlled 503, useful UI state, no leaked password |
| Farm geometry | Four corners, reversed winding, repeated vertex, crossing edges | Same area for either valid winding. Reject degenerate and crossing rings. |
| Permissions | Different authenticated owner | No private shape, analysis or layer is returned. |
| Calibration | Red reflectance 0.2 and NIR 0.6 | NDVI equals 0.5 within tolerance. A zero denominator is masked. |
| Provider agreement | Same scene and footprint from two catalogues | Check scale, offset, masks, dates and tile overlap before accepting inconsistent means. |
| Area | Two disjoint patches and a clipped boundary pixel | Include both patches, count the clipped fraction once and reconcile mapped plus unknown area. |
| Coverage | All clouds, stale data or missing source | Explicit date and reason. Never infer healthy vegetation from missing values. |
| Language | Same alert in English, Marathi and Hindi | Preserve location, numbers and uncertainty. Test speech fallback. |
| Scheduling | Same scene returned twice | One alert for the same farm, event and result version. |

The provider and area tests address concerns seen in the separate older project. Their underlying causes have not been established here.

## Preview and field review

For the standalone preview, compare counts with [the baseline](RESEARCH.md). Check all four plots, three views, keyboard navigation, touch dragging, edge exclusions and the largest-patch button. Save desktop and phone viewport results separately. See the [Phase 1 evidence](STATUS.md) for the latest browser run.

For real field trials, obtain permission, then sample both flagged and unflagged areas. Record acquisition time, visit date, crop stage, observations and uncertainty. Track true positives, false positives, missed cases and verified stable areas. Report sample sizes and exclude unknown outcomes from labelled metrics. Hold out farms and seasons during evaluation.

## Test record template

```text
Date and tester
Commit or snapshot
Environment and viewport
Dataset or synthetic fixture
Steps and expected result
Actual result and pass / fail / blocked
Evidence with private details removed
Next action and owner
```
