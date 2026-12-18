# System architecture

[Team guide](../README.md) · [Decision log](DECISIONS.md) · [Validation report](VALIDATION_REPORT.md)

## Implemented components

| Path | What runs today | View Classification |
|---|---|---|
| [frontend](../frontend/src/FarmApp.tsx) | 5-tab React + TypeScript UX (`Home`, `My Farm`, `Alerts`, `Ask AI`, `Profile`) with EN/MR/HI localization, accessible keyboard tabs, `>= 44px` touch controls, Leaflet maps and voice/transcript fallback. Vite proxies `/api`. | **Live UI** (diagnostics at `/status`) |
| [backend](../backend/app/main.py) | FastAPI with scrypt sessions, CSRF/origin checks, geospatial area validation, STAC & Open-Meteo adapters, CPU raster/zone pipeline, grounded EN/MR/HI template assistant, deduplicated alerts and `V01`/`V02` validation API. | **Live API** |
| [Migrations 0001–0009](../backend/migrations/versions) | PostgreSQL + PostGIS schema storing `farmers`, `sessions`, `farms`, versioned `boundaries`, `seasons`, `observations`, `analyses`, `analysis_layers`, `zones`, `inspections`, `ai_evaluations`, `weather_snapshots`, `alerts`, `monitoring_checks` and `validation_samples`. | **Live local DB** |
| [scripts/run_offline_demo.py](../scripts/run_offline_demo.py) | Self-contained demonstration runner seeding synthetic coordinates and mock raster/Open-Meteo HTTP servers on a disposable database (`.\demo_offline.ps1`). | **Offline Redacted Demo Fixture** |
| [Preview (`Crop Health Monitor Previews`)](RESEARCH.md) | 204-band airborne NASA/JPL AVIRIS Salinas Valley experiment (`Field comparison.html`). Independent from satellite workflows. | **Archived Research Preview** |
| [Figma wireframes](PRODUCT.md) | Illustrative mobile & web concept screens used as design reference during Phase 8 integration. | **Illustrative Prototype** |

## Implemented data and control flow

```mermaid
flowchart TD
    Farmer["Farmer (Phone / Desktop · EN / MR / HI)"] --> Tabs["5-Tab React UI (Home · My Farm · Alerts · Ask AI · Profile)"]
    Tabs -->|"/api + Session Cookie + X-CSRF-Token"| API["FastAPI App (`backend/app/main.py`)"]

    API -->|"Owner-checked reads/writes"| DB[("PostgreSQL 16 + PostGIS (`0001`–`0009`)")]
    API -->|"Async background analysis"| Raster["CPU Raster & Zone Engine (`geospatial.py`, `radar.py`, `zones.py`)"]

    Raster -->|"Live: Earth Search STAC (S2 L2A)"| S2["Sentinel-2 Optical (10 m / 20 m)"]
    Raster -->|"Live: Planetary Computer SAS (S1 RTC)"| S1["Sentinel-1 Radar (`VH/VV`, `ΔVH`)"]
    Raster -->|"₹0 Policy: Explicitly 'blocked' without creds"| Blocked["Resourcesat-2A LISS-IV & EnMAP Downloads"]
    Raster -->|"Offline Demo (`scripts/run_offline_demo.py`)"| Mock["Local Synthetic GeoTIFF & Mock STAC/Open-Meteo"]

    Raster -->|"Protected PNGs & pixel grids"| Cache["Ignored Local Raster Cache (`data/analyses/`)"]
    Raster -->|"Deduplicated alerts"| DB

    API -->|"Rounded 2-dec centroid (~11 km)"| Meteo["Open-Meteo Weather (`°C`/`mm`, 60 min cache + offline fallback)"]
    API -->|"Grounded measurements + safety check"| Assistant["Assistant (`assistant.py`: EN/MR/HI Template Fallback + Optional Local Ollama)"]
    API -->|"Consented `flagged`/`typical` splits & `unknown` exclusion"| Val["Validation & Resource Report (`validation.py` · Research Prototype)"]
```

## Service addresses

| Local service | Address | Purpose |
|---|---|---|
| Frontend | `http://127.0.0.1:5174` | 5-tab farmer UX & offline redacted demo UI (`/status` hosts system health diagnostics) |
| API | `http://127.0.0.1:8001` | Owner-scoped REST API & OpenAPI schema |
| Database | `127.0.0.1:55432` | Docker Compose PostgreSQL + PostGIS (`farmdb` volume) |

## Operational limits

- Laptop budget: verified on `16` CPU cores, `24 GB` system RAM (`~116–123 MB` Python RSS measured), **no GPU required**.
- Offline degradation: Open-Meteo outages leave saved boundaries, zone maps, and visit checklists operational (`unavailable` status shown explicitly); missing Ollama/GPU triggers deterministic grounded templates (`template_fallback`); missing external imagery renders honest empty/`no_data`/`failed` messages rather than guessing healthy areas.
