# Project-aware prediction (Phase 7A)

**Not independent final accuracy evidence.** Parsers, taxonomy, and this selector were developed on the eight development projects (layout knowledge leak). Each fold excluded the target **certificate** from retrieval. The holdout project stayed sealed.

Pipeline: `v2` (default). Baseline historical median + `min_projects=2` remains available via `pipeline=baseline`.

## What changed in estimation

Project PDFs and optional info text now contribute:

- Property type, room types, finish/scope tokens, written dimensions (stored, not converted without scale).
- Indoor/outdoor/roof area **only** when those labels appear with a number. Missing area stays missing.
- Local vision colour families as **optional evidence**, not exclusive scope (remote adapters stay disabled).

Item selection no longer emits every frequent sized duplicate. Frequent `nospec` keys stay required; extra sizes are optional unless the size string appears in the documents. Rare keys (`project_count=1`) can be `confirm` when family or nearest-project evidence exists. Descriptions that are 3D-Max / shop-drawing work are unsupported.

Quantities prefer: verified area rules for m² finish families, per-room counts for count units, k-NN of similar training projects, then historical median. Count/lump units are not scaled by area. Rates remain undated historical references.

## Original single-project experiment vs same fold v2

The Phase 6.6 experiment (100 actual catalog keys) compared with the same development fold under v2:

| Metric | Baseline (6.6 method) | v2 |
| --- | --- | --- |
| Predicted required items | 137 | 123 |
| Matched | 73 | 67 |
| Predicted only (extra) | 64 | 56 |
| Actual only (missing) | 27 | 33 |
| Precision | 53.28% | 54.47% |
| Recall | 73.00% | 67.00% |
| F1 | 61.60% | 60.09% |
| Quantity WAPE (comparable) | 1.81 | 0.50 |
| Unresolved lines | 12 | 10 |
| Financial arithmetic | OK | OK |

Extra items fell. Missing items rose. Item F1 did **not** improve on this fold. Quantity error fell.

## Sensitivity

Authorized feature probes (different indoor area, rooms, finish scope) on the development index:

- Selected **item keys** did not change (frequent `nospec` core dominates).
- **Quantities and complete-line costs did change** with indoor area (qty-per-area on m² finish families).

Inputs are used for quantities. They do not yet reshape the required item set enough, because PDF text rarely names a complete finish scope and catalog keys stay description-hashed.

## Workbooks (private artifact root)

`$DYAR_ARTIFACT_ROOT/mvp/phase7a/`

- `DYAR_Predicted_BOQ_V2.xlsx`
- `DYAR_Forecast_Final_Certificate_V2.xlsx`
- `DYAR_Prediction_Comparison_V2.xlsx`
- `DYAR_Baseline_vs_V2.xlsx`
- `DYAR_Calculation_Audit_V2.xlsx`

Arabic RTL preserved. Not in git.
