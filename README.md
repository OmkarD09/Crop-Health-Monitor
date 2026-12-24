<div align="center">

<img src="frontend/src/assets/hero-aerial.jpg" alt="Top-down golden morning aerial view of patchwork green crop fields in Maharashtra" width="100%" />

<br />

# Crop Health Monitor

**A satellite flags where to look. Only boots on soil confirm why.**

Field-level crop monitoring built for smallholder farmers in Maharashtra — draw or import your boundary once, compare dated Sentinel satellite passes, and walk straight to the changed patch first.

[![React 19](https://img.shields.io/badge/React-19-144135?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-144135?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-1f5c4a?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-1f5c4a?style=flat-square&logo=postgresql&logoColor=white)](https://postgis.net/)
[![Sentinel-2 L2A](https://img.shields.io/badge/Copernicus-Sentinel--2%20L2A-b84a1e?style=flat-square)](https://dataspace.copernicus.eu/)
[![Languages](https://img.shields.io/badge/UI-EN%20%C2%B7%20%E0%A4%AE%E0%A4%B0%E0%A4%BE%E0%A4%A0%E0%A5%80%20%C2%B7%20%E0%A4%B9%E0%A4%BF%E0%A4%A8%E0%A5%8D%E0%A4%A6%E0%A5%80-3f4a44?style=flat-square)](#features)

<p>
  <a href="#screenshots">Screenshots</a> &nbsp;&middot;&nbsp;
  <a href="#features">Features</a> &nbsp;&middot;&nbsp;
  <a href="#architecture">Architecture</a> &nbsp;&middot;&nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp;&middot;&nbsp;
  <a href="#ai-setup">Ask AI</a> &nbsp;&middot;&nbsp;
  <a href="#status--caveats">Status</a> &nbsp;&middot;&nbsp;
  <a href="#documentation">Docs</a>
</p>

</div>

---

## Overview

A field average can look healthy while one corner quietly drops. **Crop Health Monitor** tracks individual plots using **10 m Copernicus Sentinel-2 optical** and **Sentinel-1 radar** passes, pairs each unusual reading with its image date, clear-sky coverage, and local weather, and helps farmers record what they actually find on foot.

The entire experience works in **English**, **Marathi (मराठी)**, and **Hindi (हिन्दी)** on both desktop and mobile phones — and ships with both a zero-login **preview mode** (real public Maharashtra coordinates, real Sentinel overpass metadata, and Open-Meteo weather) and a full **live PostGIS workspace**.

> [!IMPORTANT]
> **Honest product boundary:** Satellite anomalies are **inspection leads, not confirmed disease diagnoses**. A drop in greenness can be a blocked dripper, uneven sowing, wet soil, or normal maturity. Every alert stays paired with its image date, clear-sky coverage, and a practical on-foot check.

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/orbital-compare.png" alt="Orbital Compare split slider between natural colour and canopy shift layers" width="100%" /><br />
      <sub><b>Orbital Compare</b> — drag across natural colour, canopy shift &amp; radar moisture</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/my-fields.png" alt="My Fields overview page showing saved Maharashtra reference plots" width="100%" /><br />
      <sub><b>My Fields</b> — filterable plot dossiers with clear-sky % &amp; status tags</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/alerts-weather.png" alt="Alerts and 7-day Open-Meteo weather panel" width="100%" /><br />
      <sub><b>Alerts &amp; Weather</b> — inspection leads paired with 7-day Open-Meteo context</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/login.png" alt="Dedicated sign in and account creation page" width="100%" /><br />
      <sub><b>Sign In &amp; Accounts</b> — dedicated auth page with Sign in / Create account tabs</sub>
    </td>
  </tr>
  <tr>
    <td width="65%" align="center">
      <img src="docs/screenshots/signed-in-fields.png" alt="Signed-in live PostGIS workspace with compact Profile and Sign out dropdown" width="100%" /><br />
      <sub><b>Live PostGIS Mode</b> — compact Profile / Sign out dropdown &amp; traced field boundaries</sub>
    </td>
    <td width="35%" align="center">
      <img src="docs/screenshots/mobile-dossier.png" alt="Mobile 390px view of Niphad Vineyard Reference dossier" width="88%" /><br />
      <sub><b>Mobile-First (390 px)</b> — zero horizontal overflow</sub>
    </td>
  </tr>
</table>

---

## Features

| Capability | What it delivers |
| :--- | :--- |
| **Field Boundaries** | Draw, edit, search, or import/export **`.geojson` / `.kml`** polygons (`>= 3` corners) on Street / Satellite / Hybrid maps. Boundaries are versioned in **PostGIS** with geodesic area calculations. |
| **Maharashtra Land Records** | Store **`7/12`, `8A`, and `Ferfar`** reference metadata directly in PostGIS (`PATCH /api/farms/{farm_id}/land-record`), convert areas in **Hectare–R, Guntha, and Acre**, and check declared vs. drawn area mismatch. *(No scraping or CAPTCHA bypassing of Mahabhulekh / Maha Bhunaksha.)* |
| **Satellite Scene Picker** | Discovers live **Sentinel-2 L2A** optical scenes (Earth Search STAC) and **Sentinel-1** radar scenes (Planetary Computer), stores per-farm discovery history, draws footprints on the map, and supports optional 30 m HLS/Landsat fallback. |
| **Indices & Walk Sheets** | Computes NDVI, NDRE, NDMI, NDWI, EVI, and SAVI rasters, separates water overlays from crop-stress zones, provides a pixel inspector, and prints clean offline walk sheets. |
| **Visits, Weather & Alerts** | Logs field visits separately from later satellite recovery, fetches local **Open-Meteo** weather (with offline fallback), and tracks deduplicated inspection alerts. |
| **Farmer-First Ask AI** | Simple **1-question &rarr; 1-answer** Q&amp;A in EN / मराठी / हिन्दी with optional browser read-aloud (`SpeechSynthesis`). Multi-model checks and the ML anomaly / XGBoost gate live inside a collapsed *Technical details* toggle. |
| **Two Seamless Modes** | Explore right away without signing in (preview mode with real Maharashtra reference coords &amp; Sentinel metadata) or sign in at `/login` for full PostGIS persistence and real satellite pixel analyses. |

### Application Views (11 routes)

| Route | Page | Purpose |
| :--- | :--- | :--- |
| `/` | Overview | Editorial landing page &amp; interactive orbital wipe preview |
| `/farms` | My Fields | Saved plot cards, crop filter, search &amp; acreage summary |
| `/farms/:id` | Field Dossier | Trend chart, scene chips, inspection zones, `7/12` panel &amp; visit log |
| `/draw` &amp; `/farms/:id/edit` | Boundary Editor | Leaflet drawing/editing, GeoJSON/KML import/export &amp; area units |
| `/explore` | Explore Area | Search any village before saving a boundary |
| `/compare` | Orbital Compare | Before/after wipe slider, NDVI rasters &amp; observation archive |
| `/alerts` | Alerts &amp; Weather | Filtered inspection leads &amp; 7-day Open-Meteo chart |
| `/ask` | Ask AI | Plain-language grounded Q&amp;A with EN/MR/HI read-aloud |
| `/login` | Sign In | Local account sign-in &amp; registration |
| `/profile` | Profile &amp; Lab | Preferences, account details, reset preview data &amp; research tools |
| `/status` | System Status | Live health checks for Vite, FastAPI, PostgreSQL &amp; PostGIS |

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend &bull; React 19 + Vite + Leaflet"]
    UI["Field Atlas UI (11 Views)"]
    MAP["Leaflet Boundary &amp; Layer Map"]
    I18N["EN &middot; मराठी &middot; हिन्दी + Read-Aloud"]
  end

  subgraph API["Backend &bull; FastAPI (Python 3.12)"]
    REST["REST API + Auth &amp; CSRF"]
    SAT["Rasterio / NumPy / SciPy Pipeline"]
    AI["Grounded Assistant &amp; Verifier"]
  end

  DB[("PostgreSQL + PostGIS<br/>Migrations 0001–0012")]

  subgraph External["External Open &amp; Optional Services"]
    STAC["Earth Search STAC<br/>(Sentinel-2 L2A)"]
    PC["Planetary Computer<br/>(Sentinel-1 / HLS)"]
    METEO["Open-Meteo<br/>Weather API"]
    LLM["Optional: OpenRouter /<br/>Groq / Local Ollama"]
  end

  UI --> REST
  MAP --> REST
  I18N --> UI
  REST --> DB
  REST --> SAT
  REST --> AI
  SAT --> STAC
  SAT --> PC
  REST --> METEO
  AI --> LLM
```

- **Strict ownership &amp; security:** Every farm, boundary version, analysis, visit, and `7/12` record is scoped to the authenticated owner (`scrypt` password hashing, CSRF protection, and session cookies).
- **Zero-hallucination grounding:** AI replies are validated against exact database dates, field names, coverage, and numbers before being shown; forbidden disease diagnoses and chemical prescriptions are rejected.

---

## Quick Start

**Prerequisites (Windows PowerShell):** Python 3.12, Node.js, and Docker Desktop with Linux containers. See [docs/SETUP.md](docs/SETUP.md) for one-time installation.

### Option 1 — Offline Demo (no internet or real farm data needed)

Runs the full stack on a temporary PostGIS database with synthetic imagery and local mock servers:

```powershell
.\demo_offline.ps1
```

Open **`http://127.0.0.1:5174`** and sign in with the demo credentials printed in the terminal. Press `Ctrl+C` to stop and clean up the temporary database.

### Option 2 — Full Local Stack

After completing one-time setup in [docs/SETUP.md](docs/SETUP.md):

```powershell
.\start.ps1
```

- **Web App:** `http://127.0.0.1:5174`
- **Health Checks:** `http://127.0.0.1:5174/status`
- **API Docs (OpenAPI):** `http://127.0.0.1:8001/docs`

To stop the servers and database from another terminal:

```powershell
.\stop.ps1
```

---

<a id="ai-setup"></a>
## Optional AI Setup (`.env`)

Copy `.env.example` to `.env` *(never commit `.env`)*. Even with **no AI configured**, `/ask` works immediately using deterministic EN/MR/HI summaries built from verified database measurements.

<details>
<summary><b>Show local Ollama &amp; free OpenRouter / Groq configuration</b></summary>

<br />

```env
# Option A: Local Ollama (zero API key; auto-detects installed models like qwen2.5:3b)
# OLLAMA_BASE_URL=http://127.0.0.1:11434
# NEMOTRON_MODEL=nemotron-mini
# QWEN_MODEL=qwen2.5:7b
# ASSISTANT_TIMEOUT_S=12.0

# Option B: OpenAI-compatible open-source cloud API (OpenRouter / Groq / Together / HF)
# LLM_API_KEY=your_key_here
# LLM_BASE_URL=https://openrouter.ai/api/v1
# LLM_MODEL=nvidia/nemotron-3.5-super-vl:free
```

- **Fast farmer path:** When `LLM_API_KEY` is configured and `compare_candidates=false` (default on `/ask`), the backend calls `cloud_llm` directly first (~1.5–2.5 s) instead of waiting on unreachable local Ollama ports.
- **OpenRouter reasoning models:** When `LLM_BASE_URL` contains `openrouter.ai`, the backend automatically sends `reasoning: {"enabled": false}` so free reasoning models (such as `nvidia/nemotron-3.5-super-vl:free`) return text directly inside `message.content`.

</details>

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 5.9, Vite 8, React Router 7, Leaflet &amp; React-Leaflet, Recharts, Lucide React, GSAP, Framer Motion, Tailwind CSS v4, custom EN/MR/HI dictionaries |
| **Backend** | FastAPI, Python 3.12, Uvicorn, SQLAlchemy, GeoAlchemy2, psycopg 3, Alembic, Pydantic v2, httpx |
| **Geospatial &amp; Data** | Rasterio, GeoPandas, Shapely, PyProj, NumPy, SciPy, pystac-client |
| **Database** | PostgreSQL + PostGIS (Docker Compose, Alembic migrations `0001`–`0012`) |
| **Testing &amp; QA** | pytest (backend), Playwright (desktop &amp; 390 px mobile browser checks), Hallmark `sloplint` |

---

## Project Layout

```text
Crop-Health-Monitor/
├── backend/              FastAPI API, satellite/geospatial & AI pipeline, migrations (0001–0012), pytest suite
├── frontend/             React + TypeScript Field Atlas UI, Leaflet editor, 7/12 tools, Playwright checks
├── scripts/              Offline demo runner, benchmark script & live satellite helpers
├── samples/              Redacted synthetic demo fixture
├── docs/                 Setup, API, database, architecture, testing, validation & screenshots
├── compose.yaml          Local PostgreSQL + PostGIS container
├── demo_offline.ps1      One-command offline demo launcher
├── start.ps1 / stop.ps1  Local stack start/stop helpers
└── .env.example          Environment template (keep real secrets in .env only)
```

---

## Status &amp; Caveats

> [!WARNING]
> **Read before deploying beyond local prototyping:**
> - **Weather API licensing:** Open-Meteo's free API is for **non-commercial** use only. Any paid or subscription deployment (such as an FPO subscription) requires a commercial weather licence.
> - **Sentinel-2 reflectance calibration:** Do not rely solely on `earthsearch:boa_offset_applied` for legacy Earth Search collections—known discrepancies exist where that flag can be inaccurate. Always validate collection-specific scale/offset against source-product pixel ranges.
> - **Not yet validated in field trials:** Independent farmer ground-truth collection and accuracy validation have not been conducted yet; the supervised **XGBoost** gate remains explicitly deferred.

| Area | Status |
| :--- | :--- |
| Sentinel-2 L2A &amp; Sentinel-1 search, processing &amp; zones | Working live |
| Field Atlas multi-page UI, `/login`, Profile dropdown &amp; EN/MR/HI | Working live |
| `7/12`, `8A`, `Ferfar` PostGIS storage &amp; GeoJSON/KML import/export | Working live |
| Open-Meteo weather caching &amp; offline fallback | Working live |
| Ask AI (template fallback, local Ollama, OpenRouter/Groq) | Working live |
| Resourcesat-2A LISS-IV (Bhoonidhi) &amp; EnMAP (DLR EOC) | Mock-tested; requires official credentials in `.env` |
| External farmer field trials &amp; supervised ML (XGBoost) | Deferred pending labeled ground-truth data |

---

## Documentation

| Guide | Guide |
| :--- | :--- |
| [Setup Guide](docs/SETUP.md) | [API Reference](docs/API.md) |
| [Architecture](docs/ARCHITECTURE.md) | [Database Schema](docs/DATABASE.md) |
| [Testing](docs/TESTING.md) | [Validation Report](docs/VALIDATION_REPORT.md) |
| [Contributing](CONTRIBUTING.md) | [Changelog](CHANGELOG.md) |

---

<div align="center">
  <sub>
    Built by <b>Team ImpactForge</b> &middot; Main repository: <a href="https://github.com/kunalbharadi/Crop-Health-Monitor">kunalbharadi/Crop-Health-Monitor</a>
  </sub>
</div>
