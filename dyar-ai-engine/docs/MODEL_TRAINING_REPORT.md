# Model training report (Phase 7)

CPU-only LOPO training. **Not a real DYAR evaluation. Not holdout scores. Not production models.**

Branch: `feature/dyar-ai-engine` only. Trained `*.joblib` / feature tables stay under `$DYAR_ARTIFACT_ROOT/train/v1/` and are gitignored. This report contains **sanitized synthetic metrics** from the software-test corpus. Those nine rows are **not** independent real projects.

## Hardware (this run)

| Resource | Observed |
| --- | --- |
| Device | CPU (no CUDA) |
| Logical CPUs | 4 |
| Memory | ~16 GiB total; training used sklearn/RF depth 3, 40 trees, `n_jobs=1` |
| Disk | ample free space on `/` |

CatBoost was **not** fit: 9 development projects < 20 required (and well under 200 rows). Item-specific models require a family in ≥ 4 train-fold projects; otherwise the global estimator is used.

## Data that was used

| Item | Value |
| --- | --- |
| Corpus | `synthetic-ml-v1` (`SYNTHETIC`) |
| Development projects | 9 (`SYNTH-ML-01` … `09`) |
| Holdout | locked (`SYNTH-ML-HOLD`); never fit, never transformed |
| Real Drive extracts | **None** |
| Split | Leave-one-**project**-out (no random row split) |
| Nested group validation | Ridge `alpha ∈ {1, 10, 100}` inner LOPO on the outer train projects |
| Seed | 7 |
| Feature schema | inference-time allowlist only |

Forbidden as inputs (hard error): executed quantity, actual payments, final cost/value, future prices. Scoring unit rates are evaluation-only and are not in `X`. Labels that are money stay `Decimal`; sklearn sees float64 **only** at the estimator boundary.

## Tasks

| Id | Target | Rows (synthetic) | Simplest useful OOF |
| --- | --- | --- | --- |
| A | BOQ item present / absent | 54 | `engineering_only` |
| B | Quantity for non-measurable families (electrical, plumbing, carpentry) | 27 | `qty_per_area` |
| C | Contracted→executed deviation (paired rows only) | 26 (5 projects) | `qty_per_area` |
| D | Final project value | 9 | `qty_per_area` |

Physical quantities (B, D) are clipped at 0. Task C deviations may be negative. Adjustments are not mixed into installed qty.

## Sanitized OOF metrics (synthetic only)

Do **not** treat these as company accuracy. Official numbers are OOF; training-split scores are not reported.

| Task | Selected | Headline |
| --- | --- | --- |
| A | engineering_only | precision/recall/F1 = 1.0000 (scope flag **is** the label generator) |
| B | qty_per_area | WAPE 0.7770; line-item financial WAPE 1.0924; worst-project WAPE 0.5525 |
| C | qty_per_area | WAPE 0.6947 (paired synthetic only) |
| D | qty_per_area | project WAPE 0.0796; worst-project WAPE 0.1709 |

Unresolved coverage was 0 on this synthetic set (every family appeared in train folds).

Compared estimators (in increasing complexity): historical median, qty-per-area, engineering-only, similar-project 1-NN, Ridge (nested α), regularized RF. Selection = **simplest** that beats historical median by F1 ≥ 0.02 or WAPE ≤ baseline − 0.02. Ridge/RF may score better on some tasks; they are not selected unless they are that simplest improvement.

## Persistence

- Replay config: package version, sklearn version, seed 7, policy `dyar-ml-eng-v1`, LOPO, nested group CV.
- Fingerprint: SHA-256 of that config (prefix printed by CLI; full digest next to private artifacts).
- If `DYAR_ARTIFACT_ROOT` is unset, training still runs and reports `models_persisted=false` with reason `DYAR_ARTIFACT_ROOT missing; models not written`.
- Models are **not** committed. `*.joblib`, `*.cbm`, `*.parquet`, `**/train/v1/` are gitignored.

## What this does not prove

- Real ~9 DYAR jobs were not synced, so coverage, WAPE, and F1 on company work are **unknown**.
- Synthetic labels partly follow the engineering baseline; task A F1=1 is expected, not a field result.
- Holdout remains locked and is not a leaderboard.

## Pending owner approval

| Id | Question | Default |
| --- | --- | --- |
| M-COV-1 | CatBoost minimum projects/rows | 20 projects and 200 rows |
| M-ITEM-1 | Item-specific ML minimum train projects | 4 |
| M-MARGIN-1 | “Useful” OOF margin | 0.02 F1 / 0.02 WAPE |
| M-ENG-1 | Engineering qty factors (`dyar-ml-eng-v1`) | Same family rules as the synthetic generator (unsigned for real BOQs) |

Engine-enforced: holdout locked; forbidden features raise; LOPO by project; transforms fit on train folds only; nonnegative physical qty; predictions labelled `predicted`; models stay private.
