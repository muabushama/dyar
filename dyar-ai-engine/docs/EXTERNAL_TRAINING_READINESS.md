# External training readiness

Sanitized. Counts are independent sources, not repeated rows. The locked DYAR project is not a training project.

## DYAR development projects

| Task | Eligible projects | Why |
| --- | ---: | --- |
| Item selection | 8 | Leave-one-project-out on the development list |
| Quantity | 8 | Same folds; v3 contracted quantities |
| Cost / rate | 8 | 4,427 undated development prices |
| Certificate reconciliation | 2 supported, 6 unsupported | Independent totals are missing on six projects |
| Semantic vision | 4 with render decks | The other 4 have no deck |
| Drawing measurement | 4 with readable room labels | No labelled floor areas; quantities stay unknown |
| Canonical mapping | 8 | Map is provisional until owner review |
| CatBoost | 0 eligible under the current gate | Gate is 20 independent projects |

## External sources

| Source | Role | Independent units | Training use |
| --- | --- | ---: | --- |
| Licensed finishing catalogs | terminology | catalogs, not projects | Already ingested; not extra DYAR projects |
| Residential BOQ, source A | BOQ text and 26 room takeoffs | 1 building | Item text only; not a DYAR fold |
| Residential BOQ, source B | BOQ item text | 1 house | Item text only |
| Geometry dwellings | rooms, walls, openings | 3,184 buildings; 3,173 with rooms | Geometry checks; no paired DYAR BOQ |
| Room drawing/workbook pairs | quantity examples | 44 room pairs; independent buildings not established | Not full-building projects |
| Aggregate finishing costs | cost relationships | 60 projects | Foreign currency; not converted |
| IFC samples | quantity validation | 2 buildings used | Validation, not DYAR training |
| Derived dwelling JSON | geometry | 0 added | Download blocked; derived from the dwelling set |

## What can be trained now

- DYAR item, quantity and rate baselines on 8 development projects.
- External terminology as an optional synonym list.
- Geometry rule checks on licensed dwellings.
- Private external geometry, room-quantity, and BOQ-matcher artifacts. These are not DYAR project models.

## What cannot be trained as a DYAR project model

- A paired external project model: there is no full-building set with both inputs and a BOQ.
- CatBoost: fewer than 20 independent DYAR projects.
- A cost model that mixes foreign aggregate costs with DYAR rates.
- Drawing quantity models: labelled areas are missing on the development drawings.
- DYAR fold scoring from the external matcher: 0 confident matches on 542 catalog items, and the matcher does not emit fold predictions.

External rows must stay grouped by source building or project. They are not added to the DYAR development count. Fitted external artifacts did not change the default `v1sel_median`.
