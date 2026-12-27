# Phase status

| Field | Value |
| --- | --- |
| Phase | **7** CPU machine-learning training |
| Status | Complete on synthetic LOPO (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Holdout unlocked | **No** |
| Trained models in git | **No** |
| Private feature tables in git | **No** |
| CatBoost fit | **No** (coverage gate) |
| PR | Not opened |

## Acceptance (7)

- [x] Tasks A–D with inference-time features only
- [x] Forbidden inputs raise (executed qty, payments, final cost, future prices)
- [x] LOPO on development projects; transforms fit on train folds; nested group CV for Ridge
- [x] No random row splits; synthetic rows not claimed as independent real projects
- [x] Item-specific / CatBoost coverage gates
- [x] Nonnegative physical quantities; deviations separate
- [x] Metrics: P/R/F1, MAE, RMSE, WAPE, line financial error, project cost error, worst-project, unresolved
- [x] Simplest useful OOF improvement vs historical median
- [x] Fingerprint, config, deps, seed, artifact hashes
- [x] Persist only to `DYAR_ARTIFACT_ROOT`; missing dest is a blocker
- [x] `docs/MODEL_TRAINING_REPORT.md` sanitized
- [ ] Real ~9 DYAR projects (blocked: Drive not synced)

## Prior phases

0B–6 remain complete on synthetic corpora. Real Drive sync still blocked.

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md).
2. Real training needs `DYAR_ARTIFACT_ROOT` and development extracts; holdout stays locked.
3. Pending ML ids in [MODEL_TRAINING_REPORT.md](MODEL_TRAINING_REPORT.md).
4. Pending QS and pricing policy ids from earlier phases.
