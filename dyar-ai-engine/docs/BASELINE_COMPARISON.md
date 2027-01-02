# Baseline vs hybrid strategies (development LOPO)

Eight development projects, certificate left out each fold. Holdout unused. Layout knowledge leak applies to every pipeline.

Original Phase 7A / 7A.1 tables are preserved. Phase 7C re-ran A–D on the restacked 7A.1+7B code with vision-aware V3 optional candidates.

## Original Phase 7A (preserved)

| | Baseline (historical median, min_projects=2) | v2 |
| --- | --- | --- |
| Precision | 0.5823 | 0.5838 |
| Recall | 0.5730 | 0.5186 |
| F1 | 0.5703 | 0.5426 |
| Extra items (mean) | 54.5 | 48.9 |
| Missing items (mean) | 59.1 | 66.4 |
| Arithmetic OK | yes | yes |

## Phase 7C four-strategy re-run (same eight folds)

| | A v1 | B v1sel+v2qty (default) | C v2 | D v3 |
| --- | --- | --- | --- | --- |
| Macro precision | 0.5823 | 0.5823 | 0.5803 | 0.5150 |
| Macro recall | 0.5730 | 0.5730 | 0.5231 | **0.5801** |
| Macro F1 | **0.5703** | **0.5703** | 0.5436 | 0.5338 |
| Extra required (mean) | 54.5 | 54.5 | 50.0 | 75.1 |
| Missing actual (mean) | 59.1 | 59.1 | 65.8 | 58.3 |
| Optional coverage | 0.0000 | 0.0000 | 0.0824 | 0.0038 |
| Quantity WAPE | 2.8703 | 1.0071 | **0.9273** | 1.0062 |
| Comparable cost WAPE | 71.81 | 11.35 | **5.63** | 11.33 |
| Arithmetic OK | yes | yes | yes | yes |

### Micro

| | A | B | C | D |
| --- | --- | --- | --- | --- |
| P / R / F1 | 0.5792 / 0.5592 / 0.5690 | same as A | 0.5776 / 0.5098 / 0.5416 | 0.5025 / 0.5657 / 0.5322 |
| Matched / predicted / actual | 600 / 1036 / 1073 | 600 / 1036 / 1073 | 547 / 947 / 1073 | 607 / 1208 / 1073 |

V3 optional coverage fell vs 7A.1 (0.0265 → 0.0038) because nearest-project keys are no longer dumped as optional without family evidence.

Worst V3 F1: 0.4821. Independent certificate totals after re-ETL: **3/23**. Formula audit: 9335 formula cells; named functions observed are almost only `SUM`; most remaining failures are incomplete qty×rate operands, not missing IFERROR.

**Default remains B (`v1sel_v2qty`).** V3 is selectable and is not the default.

Do not treat this table as commercial accuracy.

## Phase 7D vision re-run (same eight folds)

| | Default | + OpenCV | + semantic vision |
| --- | --- | --- | --- |
| Macro F1 | 0.5703 | 0.5703 | 0.5707 |
| Quantity WAPE | 1.0071 | 1.0071 | 1.0071 |
| Comparable cost WAPE | 11.35 | 11.35 | 11.35 |

The semantic gain is one fewer extra item across all folds, which is not evidence of improvement. The default is unchanged. Details: [VISION_LOCAL_MODEL_REPORT.md](VISION_LOCAL_MODEL_REPORT.md).
