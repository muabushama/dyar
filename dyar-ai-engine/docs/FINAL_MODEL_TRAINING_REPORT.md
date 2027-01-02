# Final model training report

Sanitized. Development projects only. Protocol `eval-2`. Train and targets `etl/v3`. Primary rule `contracted`. The locked project was not opened. No paid GPU, Colab, Docker, ERP, or holdout access.

## Decision

The production default remains **`v1sel_median`**: V1 item selection and historical median quantities on the all-8 development retrieval index. No arm in this pass cleared the promotion gates (mean paired gain ≥ 0.02 and Holm p ≤ 0.05 on required F1, without a quantity or cost regression). Owner aspirational targets remain unmet. This was one bounded pass.

The default is retrieval, not a fitted neural network. CatBoost stays gated (8 independent projects, gate is 20).

## What was fitted or reused

| Component | Kind | Records | Used as default |
| --- | --- | ---: | --- |
| Historical retrieval index | deterministic medians | 8 DYAR development projects; holdout excluded | yes |
| Swiss Dwellings geometry | HistGradientBoosting room type and perimeter | 3,173 buildings, 215,005 rooms (CC BY 4.0) | no (shape filter only) |
| Pakistan room QTO | Ridge on room pairs | 44 paired rooms; drawings not in the bundle | no |
| BOQ semantic matcher | TF-IDF / cosine, grouped by source | CWICR + Turkey + Uganda text pairs | no auto-approve |
| External qty factors | Swiss/Turkey wall-to-floor median | 215,003 Swiss rooms; 14 Turkey takeoffs | scored, not adopted |
| Recovered billed rates | Decimal selling rates | 1,383 rows, 649 training-eligible | scored; no missing-rate fills |
| Cached semantic vision | inputs only | 157 images, not rerun | evidence only |
| CatBoost | gated | 8 < 20 | no |

## Owner A–G (contracted, identical folds)

A, B and C are reused measurements from the previous retrieval-corrected runtime. Selection and median quantities do not use drawing-derived amounts. D, E, F and G were measured on this runtime.

| Arm | Strategy | Required P | Required R | Required F1 | Qty error | Cost error | Drawing / extra qty | Measurement |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| A | default `v1sel_median` | 0.5701 | 0.5896 | 0.5724 | 0.5398 | 0.6851 | 0 / 690 | reused |
| B | canonical identities + median | 0.5677 | 0.5949 | 0.5737 | 0.5355 | 0.6819 | 0 / 698 | reused |
| C | supervised selection + median | 0.5921 | 0.5779 | 0.5775 | 0.5482 | 0.6893 | 0 / 648 | reused |
| D | engineering qty, median fallback | 0.5701 | 0.5896 | 0.5724 | 0.5391 | 0.6838 | 28 / 690 | new |
| E | D + external wall-to-floor | 0.5701 | 0.5896 | 0.5724 | 0.5393 | 0.6839 | 28 draw + 8 external / 690 | new |
| F | billed rates fill missing medians | 0.5701 | 0.5896 | 0.5724 | 0.5398 | 0.6851 | 0 / 690 | new |
| G | C selection + engineering qty | 0.5921 | 0.5779 | 0.5775 | 0.5481 | 0.6889 | 23 / 648 | new |

Previously published default, same protocol, **before** unused-template exclusion: F1 0.5724, qty 0.5356, cost 0.6756. Do not treat those quantity and cost figures as measurements of the current retrieval runtime.

C is the best item F1 in this set (+0.0051, below 0.02). B is the best quantity (0.5355). Neither beats the default on all three endpoints. D improves drawing coverage and moves quantity/cost slightly; not a promotion. E’s external paint factor is worse than D. F did not fill any missing rates. G keeps C’s item F1 and D’s drawing overlay; quantity and cost stay worse than A.

## Geometry coverage

Measured on the eight development PDFs after written L×W fallback when vector cells are unnamed:

- Floor area and perimeter: **4 of 8** (was 2 of 8).
- Ceiling, wall, door, window quantities: **0 of 8**.
- Drawing-derived BOQ lines on D: **28 of 690** (was 16 of 690).
- Historical fallback is not counted as engineering success.

The four projects without floor area have CAD text that does not yield paired room labels, or pages with almost no extractable text. Heights and opening labels were not written on the recovered sheets, so wall and opening quantities stay missing. A printed 1:N is still only a candidate scale.

## Matching

51 high-impact candidates remain in the private owner-review workbook. 0 auto-approved. Strict confirmed equivalents are unchanged. Ambiguous mappings stay provisional.

## Limitations

- Eight independent projects cannot support CatBoost or a stable nested model for item selection.
- No external set is a full DYAR-style project with both inputs and a BOQ.
- Foreign rates were not converted to EGP.
- Certificate forecasts are contractual projections, not approved payments.
- Parser/layout knowledge leakage remains disclosed on the frozen harness.

Private bundle: `Library/media/final-training-opt/` (Agent Store). Git holds code and sanitized reports only.
