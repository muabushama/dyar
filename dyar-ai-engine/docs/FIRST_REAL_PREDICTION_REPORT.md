# First real prediction (development experiment)

**Not an independent accuracy claim.** Parsers and taxonomy were developed on all eight development projects (layout knowledge leak). The target **certificate was excluded** from retrieval and was loaded **only after** the prediction file hash was written.

| Field | Value |
| --- | --- |
| Run | `mvp-20261228T070839Z` |
| Target | one development project (anonymous id in private `experiment.json`) |
| Holdout | sealed |
| Inputs | 2D PDF and available 3D PDF; **no** certificate |
| Method | historical item retrieval + median contracted qty/rate from other projects |
| Trained models | none |

## Counts (no money amounts)

| Metric | Count |
| --- | --- |
| Predicted BOQ items | 137 |
| Actual comparable catalog keys | 100 |
| Matched keys | 73 |
| Predicted only | 64 |
| Actual only | 27 |
| Quantity disagreements (both present) | 37 |
| Unresolved predicted lines | 12 |
| Coverage | 73/100 |
| Financial arithmetic | OK |

## How to read this

Coverage 73/100 means 73 predicted catalog keys also appear on the held-out project’s contracted lines. It is **not** a quantity MAPE and **not** a commercial accuracy percentage.

Predicted-only items are frequent historical items that this project did not carry. Actual-only items were too rare in the other seven projects (`min_projects=2`) to auto-include.

Quantities are **historical medians**, not measured takeoff. Rates are **undated historical references**, not current market prices.

Private artifacts: `$DYAR_ARTIFACT_ROOT/mvp/mvp-20261228T070839Z/` (`DYAR_Predicted_BOQ.xlsx`, `DYAR_Forecast_Final_Certificate.xlsx`, `DYAR_Calculation_Audit.xlsx`, `DYAR_Prediction_Comparison.xlsx`). Not in git.
