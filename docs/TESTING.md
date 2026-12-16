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

The dependencies include pytest. There is no application test suite yet. The TypeScript configuration check does not exercise a rendered application.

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

For the standalone preview, compare counts with [the baseline](RESEARCH.md). Check all four plots, three views, keyboard navigation, touch dragging, edge exclusions and the largest-patch button. Save desktop and phone viewport results separately. Scripted checks passed during the experiment. Final browser testing is pending.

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
