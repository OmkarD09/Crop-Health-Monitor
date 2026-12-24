# Crop Health Monitor

A web app for tracking changes inside a farm field using open satellite imagery. A farmer draws or imports a field boundary once, browses dated satellite passes over time, compares before-and-after maps, and gets a short list of changed patches worth walking to first.

The interface is available in **English**, **Marathi (मराठी)**, and **Hindi (हिन्दी)** across desktop and mobile screens.

> **Honest status:** Unusual satellite readings are **inspection leads, not confirmed disease diagnoses**. A drop in greenness can be uneven sowing, a blocked dripper, wet soil, or normal maturity—always verify on foot before taking action.

---

## What it does

- **Multi-page Field Atlas UI (`11` views):** Overview (`/`), My Fields (`/farms`), Field Dossier (`/farms/:id`), Boundary Editor (`/draw`, `/farms/:id/edit`), Explore Area (`/explore`), Orbital Compare (`/compare`), Alerts & Weather (`/alerts`), Ask AI (`/ask`), Sign In (`/login`), Profile (`/profile`), and System Status (`/status`).
- **Field boundaries & Maharashtra land records:** Draw, edit, search, or import/export **`.geojson` / `.kml`** boundaries (`>= 3` corners, versioned in PostGIS with geodesic area). Includes a **`7/12`, `8A`, and `Ferfar`** reference panel (`PATCH /api/farms/{farm_id}/land-record`) with **Hectare–R, Guntha, and Acre** conversions and declared-vs-drawn area comparison. *(No scraping or CAPTCHA bypassing of Mahabhulekh/Maha Bhunaksha—users enter or import their own parcel files.)*
- **Satellite imagery & scene picker:** Searches live **Sentinel-2 L2A** optical scenes (Earth Search STAC) and **Sentinel-1** radar scenes (Planetary Computer), stores discovery history per farm, shows scene footprints on the map, and supports optional 30 m HLS/Landsat fallback when optical scenes are cloudy.
- **Change comparison & printable walk sheets:** Compares two dates side by side, separates water overlays from crop-stress zones, renders NDVI/NDRE/NDMI/NDWI/EVI/SAVI inspection layers, and formats printable walk sheets for offline field visits.
- **Field visits & weather:** Records field visits separately from later satellite recovery, fetches local weather from **Open-Meteo** (with offline fallback), and tracks deduplicated monitoring alerts.
- **Farmer-first Ask AI (`/ask`):** Simple one-question, one-answer Q&A grounded strictly in the field's verified dates, coverage, and measurements—with optional browser read-aloud (`SpeechSynthesis`). Runs with a **deterministic EN/MR/HI template fallback** by default, auto-detects local **Ollama** models, and supports optional **OpenAI-compatible cloud APIs** (e.g., OpenRouter or Groq via `LLM_API_KEY`). Multi-model checks and the ML anomaly / XGBoost gate stay tucked under a collapsed **Technical details** section.
- **Preview mode & live PostGIS mode:** Signed-out visitors can explore preview plots grounded in verified public Maharashtra coordinates, real Sentinel overpass metadata, and Open-Meteo weather (per-plot preview greenness curves remain illustrative). Sign in at `/login` (with a compact header **Profile / Sign out** dropdown) for live PostGIS storage and real satellite pixel analyses.

---

## Quick start

Prerequisites (Windows PowerShell): **Python 3.12**, **Node.js**, and **Docker Desktop** with Linux containers. See [docs/SETUP.md](docs/SETUP.md) for full first-time installation steps.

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

---

## Optional AI configuration (`.env`)

Copy `.env.example` to `.env` (never commit `.env`). Without any AI config, Ask AI still works using deterministic EN/MR/HI summaries grounded in database measurements.

```env
# Optional local Ollama (auto-detects installed models such as qwen2.5:3b)
# OLLAMA_BASE_URL=http://127.0.0.1:11434
# NEMOTRON_MODEL=nemotron-mini
# QWEN_MODEL=qwen2.5:7b
# ASSISTANT_TIMEOUT_S=12.0

# Optional OpenAI-compatible open-source cloud API (e.g. Groq or OpenRouter)
# LLM_API_KEY=
# LLM_BASE_URL=https://openrouter.ai/api/v1
# LLM_MODEL=nvidia/nemotron-3.5-super-vl:free
```

When using OpenRouter reasoning-capable `:free` models, the backend automatically sets `reasoning: {"enabled": false}` so answers return directly inside `message.content`.

---

## Stack

- **Frontend:** React 19, TypeScript, Vite 8, React Router 7, Leaflet & React-Leaflet, Recharts, Lucide React, GSAP, Framer Motion, Tailwind CSS v4 (custom EN/MR/HI copy dictionaries)
- **Backend:** FastAPI, Python 3.12, Uvicorn, SQLAlchemy, GeoAlchemy2, psycopg 3, Alembic, Pydantic v2, Rasterio, GeoPandas, Shapely, PyProj, NumPy, SciPy, pystac-client, httpx
- **Database:** PostgreSQL with PostGIS (via Docker Compose, migrations `0001`–`0012`)
- **External data sources:** Earth Search STAC (Sentinel-2 L2A), Microsoft Planetary Computer (Sentinel-1 / HLS), Open-Meteo weather *(see licensing notes below)*

---

## Project layout

```text
backend/    FastAPI API, satellite/geospatial & AI pipeline, Alembic migrations (0001–0012), pytest suite
frontend/   React + TypeScript Field Atlas UI, Leaflet map & boundary editor, land-record tools, Playwright checks
scripts/    Offline demo runner, benchmark script, live satellite check
samples/    Redacted synthetic demo fixture
docs/       Setup, API, database, architecture, testing, and validation notes
```

---

## Current status & licensing notes

This project is an early-stage prototype running locally without paid APIs or a GPU requirement.

- **Working live:** Sentinel-2 optical search/processing, Sentinel-1 radar search/processing, scene selection and discovery history, zone extraction, Open-Meteo weather caching, `7/12` land-record persistence in PostGIS, EN/MR/HI UI & read-aloud, OpenRouter/Ollama/template Q&A, and the offline demo.
- **Needs credentials (optional):** Resourcesat-2A LISS-IV (Bhoonidhi) and EnMAP (DLR EOC) download paths are implemented and tested against mocks, but stay disabled unless official credentials are supplied in `.env`.
- **Weather API licensing:** Open-Meteo's free API is for **non-commercial** use only; any paid or subscription deployment (e.g., an FPO subscription) requires a commercial weather licence.
- **Calibration note:** Sentinel-2 Level-2A reflectance calibration must account for collection-specific scale/offset conventions; do not rely solely on `earthsearch:boa_offset_applied` on legacy collections without checking source-product pixel ranges.
- **Not yet done:** External farmer field trials, independent accuracy validation, and verified labeled training datasets (the XGBoost gate remains explicitly deferred).

---

## Documentation

- [Setup guide](docs/SETUP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Database schema](docs/DATABASE.md)
- [Testing](docs/TESTING.md)
- [Validation report](docs/VALIDATION_REPORT.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
