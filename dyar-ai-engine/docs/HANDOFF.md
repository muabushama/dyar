# Handoff — Phase 5

## For the next agent

You are taking over **DYAR AI Engine** after Phase **5** (engineering quantity surveying).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not train large models
- Do not call external vision APIs or send company documents to another provider
- Do not invent waste % or hidden service dimensions
- Do not read holdout certificate/BOQ targets
- Do not commit company financial records, real drawing overlays, or render PNGs
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate
python -m dyar_ai_engine doctor
python -m dyar_ai_engine quantities --synthetic
python -m pytest
python -m ruff check src tests
```

- Quantity rules: [QUANTITY_RULES_REPORT.md](QUANTITY_RULES_REPORT.md)
- Design vision: [DESIGN_VISION_REPORT.md](DESIGN_VISION_REPORT.md)
- Drawing extraction: [DRAWING_EXTRACTION_REPORT.md](DRAWING_EXTRACTION_REPORT.md)
- Financial engine: [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md)
- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Tests (this checkpoint)

- `python -m pytest` — quantity + prior phases
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine quantities --synthetic` — dyar-qs-v1 verified; stdout counts only

## What is already true

- Drive ingest, audit, ETL, Decimal finance, 2D drawings, local design vision (Phase 0B–4)
- Deterministic QS engine: installed vs purchasing, traces, opening deducts, shared walls, outdoor scope
- Pending measurement-policy ids listed in QUANTITY_RULES_REPORT.md
- Synthetic goldens only

## Real dataset

**Not synced.** Do not fabricate real-project findings. Do not commit datasets.

## Next

Owner-approved next phase as specified (catalog matching remains later). Holdout stays locked. No training. QS pending rules need engineer sign-off before real BOQs.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
