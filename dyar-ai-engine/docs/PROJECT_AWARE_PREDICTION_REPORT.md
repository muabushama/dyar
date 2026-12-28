# Project-aware prediction (Phase 7A.1)

**Not independent final accuracy evidence.** Parsers, taxonomy, and selectors were developed on the eight development projects (layout knowledge leak). Each fold excluded the target **certificate** from retrieval. The holdout project stayed sealed.

Selectable pipelines: `v1`, `v1sel_v2qty` (measured default), `v2`, `v3`.

## Diagnosis (false negatives / false positives)

Across eight development folds, V3 required-set errors concentrated in:

| Cause | Evidence |
| --- | --- |
| Rare hashed catalog keys | Family `other` is 204 of V3 missing keys and 156 of extra keys. Description hashes do not generalize. |
| Spec / size variants | Ceramic/porcelain sized keys vs `nospec` duplicates. V2 optionalized unevidenced sizes; that cut extras and true keys. |
| Weak document scope | PDF/info text rarely names a complete finish set. Sensitivity: required **keys** did not change across area/room probes; **quantities** did. |
| Rare-item promotion | V3 marks a rare key `required` only if family-compatible **and** present in a nearest historical project. That added 7 micro true keys and many extras (mean FP 54.5 → 73.25). |
| Design-service BOQ lines | Owner deferred 2D-to-3D / 3ds Max **generation**. Historical shop-drawing / 3D-Max **contract lines** are not automatically dropped. V2 previously treated those descriptions as unsupported; V3 keeps frequent ones as required and rare ones as optional review. |
| Missing visual/engineering evidence | Indoor area still often missing. Local colour vision is high-uncertainty and not used as exclusive scope. |
| Electrical / kitchen / sanitary rares | Highest-value missing keys with independent qty×rate (199 valued missing lines) sit in those families plus `other`. Amounts stay in private artifacts, not git. |

Optional candidate coverage (V3 mean 0.0265 of actual keys) is **not** folded into required precision/recall.

## What V3 changes

- Required set starts from V1 frequent retrieval (`min_projects=2`), including design-service lines.
- Rare keys become required only with family + nearest-project evidence; otherwise optional.
- Quantities use the V2 hierarchy (qty per m², qty per room, k-NN / similar project, median). Count/lump units are not scaled by area.
- V1 and V2 remain reproducible via `--pipeline`.

## Original single-project experiment vs same fold v2 (preserved)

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

## Phase 7A.1 eight-fold summary

See [BASELINE_COMPARISON.md](BASELINE_COMPARISON.md). V3 does **not** recover baseline F1. Strategy B recovers V1 item F1 and most V2 quantity gains.

## Sensitivity

Authorized feature probes on the development index:

- Selected **item keys** did not change (frequent `nospec` core dominates).
- **Quantities and complete-line costs did change** with indoor area (qty-per-area on m² finish families).

## Workbooks (private artifact root)

`$DYAR_ARTIFACT_ROOT/mvp/phase7a/` — original V2 outputs (preserved).

`$DYAR_ARTIFACT_ROOT/mvp/phase7a1/`

- `DYAR_Predicted_BOQ_V3.xlsx`
- `DYAR_Forecast_Final_Certificate_V3.xlsx`
- `DYAR_Prediction_Comparison_V3.xlsx`
- `DYAR_Calculation_Audit_V3.xlsx`
- `DYAR_Baseline_vs_V2.xlsx` (V1 vs V3 item counts on the first fold)
- `lopo.json`, `certificate-independence.json`, `vision-pilot.json`

Arabic RTL preserved. Not in git.

## Financial extraction

ETL re-run on authorized development workbooks after the expanded evaluator. Independent certificate totals: **3/23** present (20 missing). This is unchanged from the previous measured reconciliation count. Do not report IFERROR/AVERAGE support as successful certificate extraction.
