# External data contribution

Sanitized. Independent sources, not repeated rows. The locked DYAR project is not a training project. Foreign rates were not converted to Egyptian selling prices.

## What was used in this pass

| Source | License | Independent units | What it contributed | In the default |
| --- | --- | ---: | --- | --- |
| Swiss Dwellings v3 | CC BY 4.0 | 3,173 buildings; 215,005 rooms; 701,878 walls; 351,578 openings | Compactness 0.28–0.98 for labelled grid cells; fitted room-type/perimeter model (val macro F1 0.315, perimeter MAE 0.15 m). Wall-to-floor median 3.82 scored as experiment E and not adopted | compactness filter only |
| Pakistan room QTO | CC BY 4.0 | 44 paired rooms; independent buildings not established | Ridge on workbook wall/door/window quantities. PNG drawings are not in the checksummed bundle | no |
| Turkey residential BOQ | CC BY 4.0 | 1 building; 425 lines; 26 room takeoffs | Matcher text; 14 wall takeoffs (wall-to-floor 3.29) corroborating Swiss | matcher text only |
| Uganda residential BOQ | CC BY 4.0 | 1 house; 177 lines | Matcher text | matcher text only |
| CWICR catalog | existing | 13,854 canonical records | Matcher terminology | matcher text only |
| Nigeria finishing costs | CC BY 4.0 | 60 projects | Not used as Egyptian prices | no |
| Licensed IFC samples | existing | 2 buildings | Not retrained | no |
| Cached semantic vision | existing cache | 157 images | Not rerun | evidence cache |

## What it is not

- Catalog records, rooms, and generated variants are not extra DYAR projects.
- Swiss geometry is not a DYAR BOQ model.
- Pakistan examples are rooms, not buildings.
- Experiment E applied a Swiss wall-to-floor factor to four measured floors (8 required lines). Quantity error did not beat engineering-only D, so the factor is not in the default.

## DYAR internal recovered finance (training-eligible only)

| Table | Rows | Role |
| --- | ---: | --- |
| Billed rates | 1,383 (649 eligible) | Experiment F; no missing historical medians to fill |
| Price history | 4,427 (4,200 present) | Default unit rates |
| Line items / payments / adjustments | unchanged from recovery | certificate projection only |
