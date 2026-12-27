# Handoff — Phase 4

## For the next agent

You are taking over **DYAR AI Engine** after Phase **4** (interior design vision analysis).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not train large models
- Do not call external vision APIs or send company documents to another provider
- Do not read holdout certificate/BOQ targets
- Do not commit company financial records, real drawing overlays, or render PNGs
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate
python -m dyar_ai_engine doctor
python -m dyar_ai_engine vision --synthetic
python -m pytest
python -m ruff check src tests
```

- Design vision: [DESIGN_VISION_REPORT.md](DESIGN_VISION_REPORT.md)
- Drawing extraction: [DRAWING_EXTRACTION_REPORT.md](DRAWING_EXTRACTION_REPORT.md)
- Financial engine: [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md)
- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Tests (this checkpoint)

- `python -m pytest` — vision + prior phases
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine vision --synthetic` — pypdf embedded images; P/R 1.00; remote_api false; stdout counts only

## What is already true

- Drive ingest, audit, ETL, Decimal finance, 2D drawing extraction (Phase 0B–3)
- Local design-vision pipeline: extract, classify, dedupe, aggregate, caption features, manual verify
- Furniture never assumed in contract scope
- Overlays/pages under `$DYAR_ARTIFACT_ROOT/vision/` (gitignored)
- Synthetic goldens only

## Real dataset

**Not synced.** Do not fabricate real-project findings. Do not commit datasets or render PNGs of real projects.

## Next

Owner-approved next phase as specified (catalog matching remains later). Holdout stays locked. No training. No remote vision. PyMuPDF stays off unless legal review accepts AGPL.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
