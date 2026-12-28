# Baseline vs v2 (development LOPO)

Eight development projects, certificate left out each fold. Holdout unused. Layout knowledge leak applies to both pipelines.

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

## Honest summary

- **Improved:** extra-item count (mean), quantity MAE/WAPE on most folds, use of indoor area when present, formula function coverage in the evaluator (IFERROR, AVERAGE, AND/OR, …; certificate parquet **not** re-extracted, so 3/23 independent totals is unchanged).
- **Not improved:** item F1 and recall (spec collapse and dropping 3D-Max lines removed some true keys).
- **Unchanged:** undated rates; no CatBoost; holdout sealed.

Do not treat this table as commercial accuracy.
