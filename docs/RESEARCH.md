# Visible versus hyperspectral field comparison

[Team guide](../README.md) · [Planned field analysis](SATELLITES.md)

**Question** — Can a farmer compare a familiar image with a map of unusual light patterns and choose where to inspect?

The [reference reel](https://www.instagram.com/reel/DfKBJPLtZlv/) shows two green fields and a localised difference. Our offline experiment uses archived **NASA/JPL AVIRIS airborne data from Salinas Valley, California**. The example uses neither commercial Pixxel imagery nor observations of the user's farm. It does not establish early disease detection.

## Open the experiment

The standalone preview lives in a sibling folder named `Crop Health Monitor Previews` on the development machine. It is outside both Git repositories. The team handoff package includes a copy under `Preview`. Open `Field comparison.html` in a modern browser. Its four samples are embedded, so no API or login is needed.

1. Choose Broccoli, Grapes, Celery or Romaine lettuce.
2. Switch between Visible, Compare and Inspect. Drag the divider or focus it and use the arrow keys.
3. Select a location inside the white outline. Compare its spectrum and angle with the typical spectrum.
4. Select **Show the largest patch** to focus an actual priority pixel. The marker indicates where to inspect in this archived scene.

## Data provenance

The [public dataset record](https://zenodo.org/records/15771735) credits NASA/JPL. The [university dataset description](https://www.ehu.eus/ccwintco/index.php/Hyperspectral_Remote_Sensing_Scenes) describes the crop labels and retained bands. The checksums below identify the exact inputs used.

| Input | MD5 as published and verified |
|---|---|
| `Salinas_corrected.mat` | `485d8802f4a6b4ebc0767d48dd0da06b` |
| `Salinas_gt.mat` | `7b8da653a61bb0271b27b37fb926390f` |

The HTML preview needs no downloads. To rebuild it, download the two files above from the dataset record and place them beside `prepare.py` and `template.html` in `Preview/spectral-data`. Run the following in the extracted handoff folder after [installing the geo dependencies](SETUP.md) inside `Crop Health Monitor`. The generator replaces the generated preview in this copy.

```powershell
& '.\Crop Health Monitor\.venv\Scripts\python.exe' -B '.\Preview\spectral-data\prepare.py'
```

## Method

- Select the largest connected component for each chosen crop label. Exclude two edge pixels by erosion to reduce mixing. An illustrative visible view uses contrast-stretched bands 29, 18 and 10 with one-based numbering.
- For each interior pixel with a finite nonzero spectrum `x`, measure its angle to the band-wise median interior spectrum `r` across all 204 retained bands. Compute `acos(clip(dot(x,r) / (norm(x) × norm(r)), -1, 1))` in degrees.
- Let `m` be the median angle and `MAD` the median absolute deviation from `m`. Mark candidates above `m + 3 × 1.4826 × MAD`. Keep eight-connected groups with at least four pixels. A marker selects the member of the largest group nearest its centre.
- Green means a typical spectral shape, yellow an elevated difference, red a retained group and grey an excluded edge. The share uses valid interior pixels as its denominator.

## Results checked on 17 December 2026

| Plot | Valid interior pixels | Flagged pixels | Flagged share | Threshold in degrees |
|---|---:|---:|---:|---:|
| Broccoli | 3,318 | 233 | 7.0% | 1.944 |
| Grapes | 9,803 | 521 | 5.3% | 5.338 |
| Celery | 1,690 | 208 | 12.3% | 2.202 |
| Romaine lettuce | 1,449 | 16 | 1.1% | 2.660 |

These percentages measure unusual spectral shapes within separate plots. They cannot rank crop health between plots. The labels identify crops, with no verified disease status. Normal growth, soil exposure or shadows can also affect spectral shape. A uniformly affected field may show little internal contrast.

**Next experiment** — Collect repeated dates and independent inspection records. Compare highlighted and typical patches, including missed cases. Measure warning lead time only when the first field symptoms and observation dates are known.
