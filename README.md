# Crop Health Monitor

A web app for tracking changes in a farm field using free satellite imagery. A farmer draws their field boundary once, browses available satellite scenes over time, compares before-and-after maps, and gets a short list of changed patches worth walking to first.

The interface is available in English, Marathi (मराठी), and Hindi (हिन्दी), and works on both desktop and phone screens.

## What it does

- **Field boundaries:** Draw, edit, or search for a farm boundary on street, satellite, or hybrid maps (`>= 3` corners, stored in PostGIS).
- **Satellite imagery & scene picker:** Searches live Sentinel-2 optical scenes (Earth Search STAC) and Sentinel-1 radar scenes (Planetary Computer), stores discovery history per farm, shows scene footprints on the map, and supports optional 30 m HLS/Landsat fallback when optical scenes are cloudy.
- **Change comparison & inspection patches:** Compares two dates side by side, flags changed areas as non-overlapping inspection zones, separates water overlays, and lets you print a walk sheet for the field.
- **Field visits & weather:** Records field visits separately from later satellite recovery, pulls local weather forecasts from Open-Meteo (with offline fallback), and tracks deduplicated monitoring alerts.
- **Grounded Q&A:** Answers questions about a farm's latest numbers in English, Marathi, or Hindi using deterministic templates by default (optional local Ollama support).
- **Honest status:** Unusual satellite signals are flagged as spots to inspect—not confirmed disease diagnoses.

## Quick start

Prerequisites (Windows PowerShell): Python 3.12, Node.js, and Docker Desktop with Linux containers. See [docs/SETUP.md](docs/SETUP.md) for full first-time installation steps.

### Option 1: Offline demo (no internet or real farm data needed)

Runs the full app on a temporary PostGIS database with synthetic coordinates, synthetic imagery, and local mock servers:

```powershell
.\demo_offline.ps1
```

Once ready, open `http://127.0.0.1:5174` and sign in with the demo credentials printed in the terminal. Press `Ctrl+C` to stop and clean up the temporary database.

### Option 2: Full local stack

After completing the one-time setup in [docs/SETUP.md](docs/SETUP.md):

```powershell
.\start.ps1
```

Open `http://127.0.0.1:5174` for the app (or `/status` for service health checks). Run `.\stop.ps1` in another terminal to shut down the servers and database.

## Stack

- **Frontend:** React 19, TypeScript, Vite, Leaflet, Recharts, i18next
- **Backend:** FastAPI, Python 3.12, SQLAlchemy, Alembic, Rasterio, GeoPandas, Shapely, pystac-client
- **Database:** PostgreSQL with PostGIS (via Docker Compose)
- **External APIs (optional for live mode):** Earth Search STAC, Microsoft Planetary Computer, Open-Meteo

## Project layout

```text
backend/    FastAPI API, geospatial/satellite pipeline, Alembic migrations (0001-0011), pytest suite
frontend/   React + TypeScript UI, Leaflet map & boundary editor, Playwright checks
scripts/    Offline demo runner, benchmark script, live satellite check
samples/    Redacted synthetic demo fixture
docs/       Setup, API, database, architecture, testing, and validation notes
```

## Current status

This project is an early-stage prototype running locally without a GPU or paid APIs.

- **Working live:** Sentinel-2 optical search/processing, Sentinel-1 radar search/processing, scene selection and discovery history, zone extraction, Open-Meteo weather caching, EN/MR/HI UI, and the offline demo.
- **Needs credentials:** Resourcesat-2A LISS-IV (Bhoonidhi) and EnMAP (DLR EOC) download paths are implemented and tested against mocks, but stay disabled unless you supply official credentials in `.env`.
- **Not yet done:** External farmer field trials and independent accuracy validation.

## Documentation

- [Setup guide](docs/SETUP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Database schema](docs/DATABASE.md)
- [Testing](docs/TESTING.md)
- [Validation report](docs/VALIDATION_REPORT.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
