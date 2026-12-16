# Satellite analysis plan

[Team guide](../README.md) · [Research experiment](RESEARCH.md) · [Validation](TESTING.md)

**Status** — Design for the new project. No satellite provider is connected here. The farmer supplies one boundary. The backend searches for existing observations intersecting that boundary and records the acquisition date of each one.

## Source responsibilities

| Source | Useful evidence | Limit and fallback |
|---|---|---|
| [Sentinel-2](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-2) | First source for visible imagery, greenness, red-edge and moisture indicators. | Red, green, blue and broad near-infrared bands are 10 m. Red-edge and shortwave infrared bands used here are 20 m. Mask clouds, shadows and invalid pixels. |
| [Sentinel-1](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-1) | Radar changes during cloud cover. Compare similar viewing geometry and polarisation. | Pixel spacing differs from true resolving detail. Wet soil, surface roughness and crop structure can all change the signal. Radar alone cannot confirm waterlogging. |
| [Resourcesat-2A LISS-IV](https://new1.isro.gov.in/ISRO_EN/RESOURCESAT_2A.html) | Finer visible and near-infrared detail at approximately 5.8 m when available. | Check [Bhoonidhi](https://bhoonidhi.nrsc.gov.in/bhoonidhi/htmls/FAQ2.html) for product eligibility, registration, coverage and terms. Skip any paid product. |
| [EnMAP](https://www.enmap.org/mission/) | Optional hyperspectral observations for investigating spectral differences. | A 30 m pixel may mix neighbouring crops. Check [archive availability](https://www.enmap.org/data_access/) before promising coverage. |

A 1.26 ha example covers 12,600 m², equivalent in area to 126 squares of 10 m or 14 squares of 30 m. These counts do not tell us how many clear, fully contained pixels a narrow farm has.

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
