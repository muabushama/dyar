# Handoff — Phase 7

## For the next agent

You are taking over **DYAR AI Engine** after Phase **7** (CPU machine-learning training).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not unlock holdout
- Do not commit trained models, `*.joblib`, `*.cbm`, or private feature tables
- Do not use executed qty, actual payments, final cost, or future prices as model inputs
- Do not invent current market prices, waste %, or hidden dimensions
- Do not call external vision APIs
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate
python -m dyar_ai_engine doctor
python -m dyar_ai_engine train --synthetic
python -m pytest
python -m ruff check src tests
```

- Training: [MODEL_TRAINING_REPORT.md](MODEL_TRAINING_REPORT.md)
- Evaluation rules: [EVALUATION_PROTOCOL.md](EVALUATION_PROTOCOL.md)
- Pricing: [PRICING_ENGINE_REPORT.md](PRICING_ENGINE_REPORT.md)
- Quantity rules: [QUANTITY_RULES_REPORT.md](QUANTITY_RULES_REPORT.md)
- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Tests (this checkpoint)

- `python -m pytest` — training + prior phases
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine train --synthetic` — LOPO counts; holdout unused; CatBoost skipped; stdout sanitized

## What is already true

- Drive ingest, audit, ETL, Decimal finance, drawings, vision, QS, private price book (0B–6)
- Phase 7 training code: inference-time features, LOPO, nested Ridge α, simplest-useful selection
- Synthetic nine-project corpus only; holdout locked
- Models persist only under `DYAR_ARTIFACT_ROOT`

## Real dataset

**Not synced.** Do not treat synthetic OOF metrics as DYAR accuracy. Do not commit models.

## Next

Owner-approved next phase as specified (catalog matching / Streamlit review UI remain later). Holdout stays locked. Real training needs Drive extracts + `DYAR_ARTIFACT_ROOT`.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
