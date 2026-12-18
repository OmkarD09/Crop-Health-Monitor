# Crop Health Monitor

**Continuing development or evaluating the release candidate?** Start with the [AI agent handoff](AI_HANDOFF.md) and the [Phase 9 Validation Report](docs/VALIDATION_REPORT.md) (**research prototype** status — zero external field trials yet, effectiveness claims open).

**Where should I walk first?** A farmer marks a field once. The application compares usable satellite observations over time, highlights non-overlapping inspection patches, tracks field visits separately from later measured recovery, and answers questions in **English**, **मराठी** and **हिन्दी** without requiring technical index names.

## Launch modes

1. **Live stack (`.\start.ps1`):** After [first-time setup](docs/SETUP.md), run `.\start.ps1` from this folder in PowerShell and open [My farms](http://127.0.0.1:5174/) or [System status](http://127.0.0.1:5174/status). Use `.\stop.ps1` in a second terminal for full shutdown.
2. **Offline Redacted Demo (`.\demo_offline.ps1`):** Run a self-contained demonstration using synthetic coordinates, synthetic imagery rasters, local STAC/Open-Meteo mocks and a disposable PostGIS database — **no internet access, private farm records or paid services required** (details in [Setup](docs/SETUP.md#6-offline-redacted-demo)).

## Documentation & presentation artifacts

| Question | Document |
|---|---|
| What is built and verified right now? | [Project status](docs/STATUS.md) · [Validation report](docs/VALIDATION_REPORT.md) |
| What are the system components & view labels? | [Architecture diagram](docs/ARCHITECTURE.md) |
| What is the full technical & outcome summary? | [Project report](docs/PROJECT_REPORT.md) |
| Where are presentation slides & demo cues? | [Slides deck](docs/DEMO_SLIDES.md) · [Demo script](docs/DEMO_SCRIPT.md) |
| What can a farmer do in the 5-tab UI? | [Product and screens](docs/PRODUCT.md) |
| What routes and database schema exist? | [API contract](docs/API.md) · [Database design](docs/DATABASE.md) |
| How do installation and verification work? | [Setup guide](docs/SETUP.md) · [Testing and validation](docs/TESTING.md) |
| What changed in each phase? | [Decision log](docs/DECISIONS.md) · [Changelog](CHANGELOG.md) · [Roadmap](docs/ROADMAP.md) |

**Project constraints** — Keep additional spend at ₹0. Keep the older sibling `CropMonitor` project independent. Keep real farm boundaries, credentials and imagery out of Git. Never present an unusual signal as a confirmed diagnosis.
