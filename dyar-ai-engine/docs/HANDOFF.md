# Handoff — Phase 2

## For the next agent

You are taking over **DYAR AI Engine** after Phase **2** (deterministic financial engine).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not train models
- Do not read holdout certificate/BOQ targets
- Do not commit company financial records
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate
python -m dyar_ai_engine doctor
python -m dyar_ai_engine finance --synthetic
python -m pytest
python -m ruff check src tests
```

- Financial engine: [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md)
- ETL: [ETL.md](ETL.md)
- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Tests (this checkpoint)

- `python -m pytest` — 116 passed
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine finance --synthetic` — complete + accountant_reviewed goldens verified; incomplete/mismatch not verified

## What is already true

- Drive ingest, holdout-locked audit, canonical ETL (Phase 0B–1)
- Decimal financial engine with traces, rounding policy, double-count guards
- Synthetic goldens only; company books stay out of git
- Ambiguous company rules listed as pending owner/accountant approval

## Real dataset

**Not synced.** Do not fabricate real-project findings. Do not commit datasets.

## Next

Owner-approved Phase 3 as specified at the time (roadmap 2D geometry may still be pending). Holdout stays locked. No training. Financial defaults in [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md) need accountant sign-off before use on real certificates.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
