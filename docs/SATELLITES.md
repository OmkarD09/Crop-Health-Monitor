# Satellite analysis and source status

[Team guide](../README.md) · [Research experiment](RESEARCH.md) · [Validation](TESTING.md)

**Current status (`feature/map-and-satellites`)** — Sentinel-2 and Sentinel-1 free live pipelines are connected and verified end to end. Resourcesat-2A LISS-IV and EnMAP remain **blocked** on ₹0 without institutional credentials (`BHOONIDHI_USER_ID`/`BHOONIDHI_PASSWORD`, `DLR_EOC_USERNAME`/`DLR_EOC_PASSWORD`). Analyses record per-layer dates/resolutions/quality limits, explicitly separate contributing vs. excluded sources, render unknown/cloudy pixels in gray (`#96a39b`, never green), and report `four_source_combined = false` until all four sources contribute real verified pixels.

## Source status (Implemented vs. Live Verified vs. Blocked)

| Source | Integration State | Verification & Limits at ₹0 |
|---|---|---|
| [Sentinel-2](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-2) | **Implemented & Live Verified** | Earth Search L2A STAC search, 10 m (`NDVI`, `NDWI`, `EVI`, `SAVI`) and native 20 m (`NDRE`, `NDMI`) indices, 20 m `SCL` cloud/shadow masking, single calibration, and no-data/failure handling verified live on `S2C_43QDB_20261209_0_L2A`. |
| [Sentinel-1](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-1) | **Implemented & Live Verified** | Planetary Computer `sentinel-1-rtc` + SAS signing verified live (`S1D_IW_GRDH_1SDV_20261218T005404_...` paired with `2026-11-24`). Enforces `(orbit_state, relative_orbit, instrument_mode)` match for `ΔVH` and explains single-pass or orbit-mismatched exclusions honestly. Radar reflects moisture/roughness/structure separately from optical greenness. |
| [Resourcesat-2A LISS-IV](https://new1.isro.gov.in/ISRO_EN/RESOURCESAT_2A.html) | **Implemented (credential-gated) · Blocked Live** | Authorized Bhoonidhi Bearer auth + COG clip implemented in [providers_extra.py](../backend/app/providers_extra.py) and tested via HTTP mocks; live access is **blocked** without NRSC account & LISS-IV API enablement (sub-5 m / commercial-restricted archive policy under ₹0). |
| [EnMAP](https://www.enmap.org/mission/) | **STAC Verified · Download Blocked Live** | Live DLR EOC STAC coverage search + 30 m interior pixel adequacy check (`>= 12` pure pixels) passed live (`36` pixels on test field); `METADATA.XML` wavelength-matched Red/NIR/Red-edge band selection and DLR Basic Auth raster clipping are implemented in [providers_extra.py](../backend/app/providers_extra.py) and tested via HTTP mocks. Live downloads stay **blocked** at ₹0 without free institutional/exempt DLR UMS credentials. |
| HLS / Landsat 30 m Fallback | **Implemented (opt-in) · Tested via Mocks** | [hls_optical.py](../backend/app/hls_optical.py) queries Planetary Computer `hls2-s30`, `hls2-l30`, and `landsat-c2-l2` with public SAS signing when Sentinel-2 is cloudy and `include_hls_fallback=true`; applies Fmask/QA_PIXEL cloud/shadow masks and requires `>= 12` pure 30 m interior pixels. |

A 1.26 ha example covers 12,600 m², equivalent in area to 126 squares of 10 m or 14 squares of 30 m. These counts do not tell us how many clear, fully contained pixels a narrow farm has.

## Display controls and layer provenance

- **Background vs. Overlays:** [SatelliteAnalysis.tsx](../frontend/src/SatelliteAnalysis.tsx) and [InspectionZones.tsx](../frontend/src/InspectionZones.tsx) separate **Background map (`Street | Satellite | Satellite + Labels`)** (OpenStreetMap and Esri World Imagery / Reference Labels / `VITE_SAT_TILE_URL`; no unofficial Google tile URLs) from toggleable **Crop-Analysis Overlays** with adjustable opacity sliders and Baseline NDVI date-vs-date swipe comparison.
- **Provenance & Honesty:** Each analysis returns `contributing_sources`, `excluded_sources` (with status/reason/note), `four_source_combined` (`false` unless all 4 sources succeed), and per-layer `observed_at`, `coverage_fraction`, and `quality_note`. Clear source and error messages appear when imagery is unavailable or tiles fail to load.

## Proposed Sentinel-2 index definitions

Use calibrated, dimensionless surface reflectance. Apply each product's scale and offset exactly once. In the table, B2 is blue, B3 green, B4 red, B5 red edge, B8 broad near-infrared, B8A narrow near-infrared and B11 shortwave infrared. Align inputs before arithmetic. Mask invalid values and near-zero denominators.

| Index | Proposed expression | Interpretation |
|---|---|---|
| NDVI | `(B8 - B4) / (B8 + B4)` | Greenness. Harvest or normal maturity may cause a drop. |
| NDRE | `(B8A - B5) / (B8A + B5)` | Chlorophyll-related change, sensitive to growth stage. |
| NDMI | `(B8A - B11) / (B8A + B11)` | Vegetation moisture signal. Root-zone moisture needs field observations. |
| NDWI | `(B3 - B8) / (B3 + B8)` | Open-water variant. Dense canopy can conceal water. |
| EVI | `2.5 × (B8 - B4) / (B8 + 6 × B4 - 7.5 × B2 + 1)` | Vegetation variation in dense cover. |
| SAVI | `1.5 × (B8 - B4) / (B8 + B4 + 0.5)` | Reduces soil influence with an initial soil adjustment of 0.5. |

Record band choices with the algorithm version. Substituting B8 for B8A changes the series. Review the [ESA band guide](https://eo4society.esa.int/wp-content/uploads/2025/12/SNAP_Fitrzyk.pdf#page=13) and [USGS vegetation index references](https://www.usgs.gov/landsat-missions/landsat-surface-reflectance-derived-spectral-indices) before implementation.

## From scene to inspection map

1. Check the field outline, crop, sowing date and observation window. Search independent archives, deduplicate overlaps and retain scene IDs.
2. Read only the required bands and area where supported. Preserve original resolution, coordinate reference system, transforms, quality masks and coverage. Prepare radar separately from optical bands.
3. Compare compatible measurements over time. Use a common grid only when meaningful. Never describe an upsampled 30 m measurement as 5.8 m evidence.
4. For proposed fusion, keep source dates and contributions visible. Correlated greenness indices do not count as independent confirmations. If dates conflict or coverage is weak, lower certainty or withhold the alert.
5. Clip all resulting zones to the saved boundary. Separate missing coverage and water indications from vegetation priority. Store reasons, units and exclusions.
6. Show the location, date and next field check. Compare later observations with the same patch and record farmer feedback.

**Proposed display** — Green for stable, yellow for watch, orange for moderate decline, red for check first, grey for insufficient data. Blue is a possible water overlay. Use labels and avoid double-counting blue areas. The [Figma design](PRODUCT.md) simplifies these levels. The standalone experiment uses a different legend.

## Models and evaluation

Start with measurable rules. Evaluate K-Means for descriptive zones and Isolation Forest for unusual observations only after quality control. XGBoost requires reliable labels and held-out farms and seasons. Compare false alarms and missed cases against the rule baseline. A local assistant such as Nemotron or Qwen may summarise verified results. It may not invent observations or make the underlying area calculation. Prithvi, GeoNeMo and GPU acceleration remain optional research ideas.
