# Hybrid accuracy recovery

Sanitized. Development projects only. Protocol `eval-2`. Train and targets `etl/v3`. Primary rule `contracted`. The locked project was not opened. Promotion thresholds are unchanged.

## Decision

The default pipeline remains **`v1sel_median`**. No strategy in this pass cleared the promotion gates. Owner targets remain unmet.

Historical retrieval now ignores blank or zero contracted rows as unused template lines. Catalog text and valid historical rates stay. That evidence correction is independent of the drawing predictor. It does not change required F1. Quantity and cost move slightly against the previously published default.

## Hybrid A–E (same folds, contracted)

| Arm | Strategy | Required P | Required R | Required F1 | All-target qty error | Coverage | Cost error | Drawing-derived lines |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | default `v1sel_median` | 0.5701 | 0.5896 | 0.5724 | 0.5398 | 0.5896 | 0.6851 | 0 / 690 |
| B | supervised selection + median qty | 0.5921 | 0.5779 | 0.5775 | 0.5482 | 0.5779 | 0.6893 | 0 / 648 |
| C | canonical identities + median qty | 0.5677 | 0.5949 | 0.5737 | 0.5355 | 0.5949 | 0.6819 | 0 / 698 |
| D | A selection + engineering qty, median fallback | 0.5701 | 0.5896 | 0.5724 | 0.5402 | 0.5896 | 0.6864 | 16 / 690 |
| E | B selection + engineering qty, median fallback | 0.5921 | 0.5779 | 0.5775 | 0.5487 | 0.5779 | 0.6906 | 16 / 648 |

Previously published default, same protocol, before unused-template exclusion: F1 0.5724, qty 0.5356, cost 0.6756.

A component may be used for its supported task without adopting a worse quantity or price. B is the best item F1 in this pass (+0.0051, below 0.02). C is the best quantity in this pass (0.5355). Neither beats the published default on all three endpoints. D and E do not improve quantity or cost over A and B.

## Engineering coverage

Real development PDFs were read with the holdout sealed. Root causes of the earlier 0/8 measured areas:

- CAD sheets store unitless sizes. Those are now paired with nearby room labels when two written lengths exist.
- A title-block 1:N disagreed with written dimension-to-vector calibration and used to void the written scale. Printed scale stays a candidate only.
- The first 2D PDF in a folder is often not the CAD sheet. The CAD sheet is chosen by vector and dimension evidence.
- Dense CAD hatch is not polygonized. Swiss Dwellings compactness still filters grid cells.

Measured after those fixes: floor area and perimeter on **2 of 8** projects. Ceiling, wall, door, and window quantities stay missing (no written height, no opening labels). Drawing-derived BOQ lines: **16 of 690** on D (ceramic, marble, porcelain, skirting). Historical median remains the quantity for the rest. Historical fallback is not counted as engineering success.

## Matching

542 catalog identities. Strict confirmed equivalents remain 2. The reused external matcher scores 212 of 270 review candidates above 0.71 and blocks 36 on room or surface. **0 auto-approved.** 51 high-impact candidates were written to the private owner-review workbook with a matcher sheet. Ambiguous mappings stay provisional.

## Final training owner A–G

Same protocol and folds. A–C reused (selection/median do not use drawing quantities). D–G measured after the written-room fallback. Default unchanged. See [FINAL_MODEL_TRAINING_REPORT.md](FINAL_MODEL_TRAINING_REPORT.md).

## Conditional internal pilot

If an internal pilot is authorized, keep `v1sel_median` as the product default. Use C when identities are the question, B when item selection is the question, and D only as a review overlay on drawing-derived lines (28 of 690 after the written-room fallback). Do not unlock holdout. Do not merge without owner approval.
