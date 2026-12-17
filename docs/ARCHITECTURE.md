# System architecture

[Team guide](../README.md) · [Decision log](DECISIONS.md)

## Present state

| Path | What exists |
|---|---|
| [frontend](../frontend/package.json) | React, Vite, TypeScript, Tailwind, Leaflet, translation and chart dependencies. [Vite](../frontend/vite.config.ts) is configured to proxy `/api`. |
| [backend](../backend/app/main.py) | FastAPI health endpoint, short-lived Psycopg connections, Alembic migrations and automated tests. |
| [compose.yaml](../compose.yaml) | One database service. PostgreSQL with PostGIS and a named volume. |
| [.env.example](../.env.example) | Local database settings. The real `.env` stays private. |

[Start](../start.ps1) brings up the Compose database. The [development runner](../dev.py) applies migrations and serves FastAPI and Vite on loopback. The [status page](../frontend/src/App.tsx) checks the proxy at load, every 30 seconds and on demand. The Figma prototype, older CropMonitor application and [standalone research preview](RESEARCH.md) are separate.

## Proposed request and data flow

```mermaid
flowchart TD
    A["Farmer on phone or desktop"] --> B["React map and dashboard"]
    B -->|/api| C["FastAPI validates identity and boundary"]
    C --> D[("PostGIS farms and observations")]
    C --> E["Local analysis job"]
    E --> F["Search available imagery"]
    F --> G["Check quality, align bands and clip field"]
    G --> H["Compute indices and changes"]
    H --> I["Combine compatible evidence"]
    I --> D
    I --> J["Local raster files"]
    C -->|Reads summaries and layers| J
    C -->|Returns dated map and next action| B
```

| Local service | Address | Status |
|---|---|---|
| Frontend | `http://127.0.0.1:5174` | Accounts and farms. Diagnostics at /status. |
| API | `http://127.0.0.1:8001` | Health, accounts, farms, boundaries and seasons. |
| Database | `127.0.0.1:55432` | Tested. Container listens on 5432. |

## Responsibilities

- **Frontend** collects boundaries and crop details, translates the display and presents evidence. It should never hold provider secrets or calculate the authoritative area.
- **API** validates ownership and geometry, serves data and requests analysis. Start with a simple local job and explicit state. Add a queue only if a measured workload requires one.
- **Provider adapters** return a source identifier, timestamp, footprint, band metadata and quality flags. Credentials and timeouts belong here.
- **Analysis** preserves the original measurements, units and masks. Version results by farm boundary, source scene, processing parameters and algorithm. Keep source-specific failure reasons.
- **Storage** keeps searchable metadata and geometry in PostGIS. Large files go under ignored local storage, with references in the database. A changed boundary invalidates results tied to its old version.
- **Assistant** explains computed evidence. A missing language model must leave a usable map and a plain-language fallback.

## Operational limits

The development laptop has 24 GB of system memory and 6 GB of GPU memory. Process spatial windows and required bands first. Bound the number of concurrent jobs and measure peak memory before adding GPU models. Do not assume satellite searches or scheduled jobs work while the machine is offline.
