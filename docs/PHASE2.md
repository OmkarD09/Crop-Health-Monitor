# Phase 2 implementation

The application now supports local farmer accounts, saved farms, crop seasons and versioned boundaries. Open the app at [My farms](http://127.0.0.1:5174/) after running the startup script. [System status](http://127.0.0.1:5174/status) remains available.

## Using the app

1. Create an account with your name, a username and a password of at least 12 characters.
2. Select Add farm. Enter the name, crop and sowing date.
3. Move and zoom the map to your field, optionally use your device location, and tap at least four corners in perimeter order. You can also enter longitude and latitude pairs directly.
4. Drag numbered markers to correct the outline, or remove and re-enter corners. The first corner is automatically joined to the last.
5. Select Calculate area. Correct any reported errors, review acres and hectares, then save.
6. Open a saved farm to add another season, edit its boundary or view an older outline. A boundary edit saves a new version.
7. Sign out when finished. The farms remain in this installation's database.

Coordinate order is longitude followed by latitude. Both values can sometimes be numerically valid when swapped. Always inspect the map location. The API cannot infer the intended field from ambiguous coordinates.

## Account and session decisions

The local prototype uses username accounts without email or phone verification. Names are 3–32 ASCII letters, digits or underscores and are normalized to lowercase. Passwords accept 12–128 characters. There is no password recovery flow.

Passwords use scrypt with a random 16-byte salt and N=131072, r=8, p=1. The configuration follows the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Sessions use random 32-byte tokens. Only their SHA-256 digests are stored in PostgreSQL. Sessions expire after 12 hours, rotate on sign-in and are removed on sign-out.

The cookie is HttpOnly and SameSite=Strict. Writes require a permitted local Origin and, for authenticated routes, a session-specific CSRF token. Validation responses omit raw submitted values. Responses are uncached. Sign-in and registration share a limit of 10 requests per minute per client address per process.

These settings target the loopback development server. Internet deployment needs HTTPS with Secure cookies, configured origins, a shared rate limiter and a reviewed account recovery process. The [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) describes cookie protections. No public deployment is configured.

## Farm storage

Migration 0002_accounts adds farmers, sessions and seasons, and a foreign key from farms to their owner. Existing Phase 1 owner IDs are retained as imported owners without login credentials. New farms save the owner, first boundary and first season in one transaction.

Every farm read, boundary history request, boundary update and season operation checks the authenticated owner. Another owner's identifier produces 404. Client-supplied owner and area fields are rejected.

Boundary updates lock the farm row and require the caller's expected version. Concurrent stale edits return 409. Historical outlines and their areas remain unchanged. Downgrading 0002 removes accounts, sessions and seasons while preserving the Phase 1 farm and boundary tables. Use downgrade only in disposable tests.

## Geometry

The API accepts one polygon exterior with 4–1,000 distinct corners, optional explicit ring closure and WGS 84 coordinates. It rejects non-finite values, out-of-range coordinates, duplicate corners, crossing edges, zero area, holes and date-line crossings. Either winding order is accepted and normalized.

PostGIS calculates the authoritative geodesic area. A test compares that result against pyproj's WGS 84 geodesic calculation. Acres use 4,046.8564224 square metres and hectares use 10,000 square metres.

## Map service

Leaflet displays [OpenStreetMap](https://www.openstreetmap.org/copyright) tiles with attribution. Requests follow the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/). No bulk downloads or offline tile cache are implemented. The base map needs an internet connection. Coordinate entry and saved boundary rendering work when tiles are unavailable.

A different tile service can be configured through Vite's VITE_TILE_URL. Review the provider's attribution and usage terms when changing it. Device location is requested only when the farmer selects Use my location.

## Verification

Run the backend checks with Docker's database available.

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -q
npm.cmd --prefix frontend run build
```

The full browser check needs installed Chrome and free ports 8001 and 5174. Stop the web runner with Ctrl+C first, leaving the database running.

```powershell
.\.venv\Scripts\python.exe verify_phase2.py
```

The runner creates a randomly named disposable database, applies migrations, launches test servers, runs the farmer and status-page browser tests, and removes its test database. It does not create sample accounts or farms in the main database. Screenshots go to frontend/test-results and server output goes to phase2-browser.log. Both are ignored by Git.

Desktop and mobile tests deliberately block map tiles to verify the fallback. They exercise account creation, manual and mouse/touch boundary input, desktop marker dragging, two saved farms, refresh, sign-out and sign-in, another account's access, invalid geometry, earlier boundary versions and crop seasons. Mobile checks use Chrome emulation, with physical-device review still open.

To also verify every visible tile on one freshly opened saved farm, set `$env:CHECK_MAP_TILES = '1'` before running the browser script. This optional check requires internet access. The local verification passed with that option.
