# Evaluation protocol

Phase 6 does **not** train or score models. Pricing tests prove fallback kind, cutoff isolation, holdout refusal, and Decimal attach on a SYNTHETIC book. Quantity lines still use exact `Decimal` equality against `quantity/goldens/engineer_reviewed.json`. Drawing quantities and design-vision P/R remain software tests, not substitutes for real-plan review. This document freezes the rules so later phases cannot silently skip them.

## Split

- Unit of split: **project**, not line. Lines from one project must not leak across train/eval.
- Holdout is locked in Phase 0C from **document completeness + anonymous id**, never from certificate target values.
- Holdout certificate/BOQ contents are excluded from development tools and from ETL extracts.
- Historical pricing evaluation may use only rates whose `effective_date` is on or before the prediction cutoff. Holdout project rates must not enter the price book.
- Learned preprocessing (token vocabularies, encoders) must be fit on **training-fold projects only**. Fitting on the holdout id is a hard error.
- Synthetic fixtures are for software tests only. They are not an evaluation set.

## Labels

| Target | Kind required on the label |
| --- | --- |
| Takeoff quantity | `measured` or `actual` (never evaluate against another prediction) |
| Unit cost index | `actual` from authorized quotes/POs only |
| Catalog match | human-reviewed SKU or explicit unmatched |

Unlabelled rows are excluded, not imputed.

## Metrics (later)

- Quantity: mean abs percent error on lines that have a measured/actual value and the same UOM
- Match: precision/recall on SKU, plus unmatched rate
- Calibration: confidence vs hit rate for predicted lines
- Leakage check: overlap of project codes across splits must be zero

## Promotion gates

A model artifact may be recorded under `DYAR_ARTIFACT_ROOT` only if:

1. Training command is replayable (pinned deps, seed, data manifest hash)
2. Eval report is stored next to the artifact
3. Provenance on outputs is `predicted`
4. No confidential raw files were copied into git

## Forbidden

- Reporting accuracy on the training split as the official number
- Filling missing actuals with predictions before scoring
- Training in Phase 0A–6
- Scoring a quote against rates that did not exist at the prediction cutoff
- Treating a historical comparable as a current market price
