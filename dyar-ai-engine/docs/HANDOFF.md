# Handoff — Phase 6

## For the next agent

You are taking over **DYAR AI Engine** after Phase **6** (independent pricing engine).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not train large models
- Do not invent current market prices
- Do not commit confidential price books or `*.sqlite` rate files
- Do not read holdout certificate/BOQ targets or holdout rates
- Do not call external vision APIs or send company documents to another provider
- Do not invent waste % or hidden service dimensions
- Do not commit company financial records, real drawing overlays, or render PNGs
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate
python -m dyar_ai_engine doctor
python -m dyar_ai_engine pricing --synthetic
python -m pytest
python -m ruff check src tests
```

- Pricing: [PRICING_ENGINE_REPORT.md](PRICING_ENGINE_REPORT.md)
- Quantity rules: [QUANTITY_RULES_REPORT.md](QUANTITY_RULES_REPORT.md)
- Design vision: [DESIGN_VISION_REPORT.md](DESIGN_VISION_REPORT.md)
- Drawing extraction: [DRAWING_EXTRACTION_REPORT.md](DRAWING_EXTRACTION_REPORT.md)
- Financial engine: [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md)
- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Tests (this checkpoint)

- `python -m pytest` — pricing + prior phases
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine pricing --synthetic` — fallback counts only; stdout has no EGP amounts

## What is already true

- Drive ingest, audit, ETL, Decimal finance, 2D drawings, local design vision, QS (Phase 0B–5)
- Private SQLite price book: date-aware lookup, fallback chain, holdout blocked, approved overrides + audit
- Finance attach fills missing supply/install rates from material/labor only (opt-in; goldens unchanged)
- Synthetic seed only; `*.sqlite` gitignored

## Real dataset

**Not synced.** Do not fabricate real-project rates. Do not commit price books.

## Next

Owner-approved next phase as specified (catalog matching / SKU unmatched queue remains later). Holdout stays locked. No training. Pricing pending ids in PRICING_ENGINE_REPORT.md need owner sign-off before a real book is loaded.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
