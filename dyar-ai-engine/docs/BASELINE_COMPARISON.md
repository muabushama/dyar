# Baseline vs v2 vs v3 (development LOPO)

Eight development projects, certificate left out each fold. Holdout unused. Layout knowledge leak applies to every pipeline. Original Phase 7A numbers are preserved below; Phase 7A.1 re-ran the same splits.

## Original Phase 7A (preserved)

Macro averages of **project-level** scores (not a final claim):

| | Baseline (historical median, min_projects=2) | v2 |
| --- | --- | --- |
| Precision | 0.5823 | 0.5838 |
| Recall | 0.5730 | 0.5186 |
| F1 | 0.5703 | 0.5426 |
| Extra items (mean) | 54.5 | 48.9 |
| Missing items (mean) | 59.1 | 66.4 |
| Arithmetic OK | yes | yes |

Quantity WAPE fell on seven of eight folds (example: original experiment fold 1.81 → 0.50). One fold stayed near 1.0 with a slightly worse WAPE.

Worst v2 F1 in this run: 0.4583 (precision 0.4472, recall 0.4701).

## Phase 7A.1 four-strategy re-run (same eight folds)

Strategies:

- **A** `v1` — original frequent item selection + V1 quantities
- **B** `v1sel_v2qty` — original frequent item selection + V2 quantities
- **C** `v2` — V2 item selection + V2 quantities
- **D** `v3` — hybrid V1 required set + scoped rare items + V2 quantities

### Macro (project-level means)

| | A v1 | B v1sel+v2qty | C v2 | D v3 |
| --- | --- | --- | --- | --- |
| Precision | 0.5823 | 0.5823 | 0.5803 | 0.5175 |
| Recall | 0.5730 | 0.5730 | 0.5231 | 0.5801 |
| F1 | 0.5703 | 0.5703 | 0.5436 | 0.5367 |
| Extra required items (mean) | 54.5 | 54.5 | 50.0 | 73.25 |
| Missing actual items (mean) | 59.1 | 59.1 | 65.75 | 58.25 |
| Optional candidate coverage | 0.0000 | 0.0000 | 0.0812 | 0.0265 |
| Quantity WAPE | 2.8703 | 0.9843 | 0.9028 | 0.9835 |
| Quantity MAE | 130.68 | 68.23 | 67.25 | 68.07 |
| Arithmetic OK | yes | yes | yes | yes |

### Micro (pooled keys)

| | A v1 | B v1sel+v2qty | C v2 | D v3 |
| --- | --- | --- | --- | --- |
| Precision | 0.5792 | 0.5792 | 0.5776 | 0.5088 |
| Recall | 0.5592 | 0.5592 | 0.5098 | 0.5657 |
| F1 | 0.5690 | 0.5690 | 0.5416 | 0.5357 |
| Matched / predicted / actual | 600 / 1036 / 1073 | 600 / 1036 / 1073 | 547 / 947 / 1073 | 607 / 1193 / 1073 |

### Quantity WAPE by unit (mean of folds that have that unit)

| Unit | A v1 | B | C v2 | D v3 |
| --- | --- | --- | --- | --- |
| m2 | 0.4853 | 0.5000 | 0.5002 | 0.4997 |
| pcs | 8.6619 | 2.1077 | 1.9758 | 2.1060 |
| lm | 1.0671 | 1.1263 | 1.1263 | 1.1263 |
| مط | 0.6765 | 0.7840 | 0.7840 | 0.7833 |
| مقط | 249.9999 | 83.4165 | 83.4165 | 83.4165 |

Lump/مقط WAPE remains extreme because comparable counts are tiny; it is reported, not dropped.

Worst V3 F1: 0.4822 (P 0.4485, R 0.5214). Unresolved required lines exist on every fold.

### Independent certificate totals (re-extracted)

Re-ran authorized development ETL with the current formula evaluator. **3/23** certificate totals independently present. 20 missing. Unknown 0. Formula-function coverage is **not** counted as successful extraction.

## Recommendation

No single strategy wins every metric.

- **B (`v1sel_v2qty`) is the measured default:** same item F1/recall as V1, most of the V2 quantity improvement (WAPE 2.87 → 0.98).
- **C (`v2`)** has the best quantity WAPE (0.90) and fewer extra required items, at the cost of recall/F1.
- **D (`v3`)** slightly raises recall (macro 0.5801 vs 0.5730; micro +7 true keys) by keeping design-service lines and adding scoped rare required items, but precision and F1 fall because extras rise (73 vs 54). Optional coverage is reported separately and is **not** counted as required recall.
- **A (`v1`)** remains the item-selection baseline.

CLI default is therefore `--pipeline v1sel_v2qty`. `--pipeline v3` stays available.

Do not treat this table as commercial accuracy.
