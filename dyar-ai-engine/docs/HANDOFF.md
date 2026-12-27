# Handoff — Phase 3

## For the next agent

You are taking over **DYAR AI Engine** after Phase **3** (2D engineering drawing extraction).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not train models
- Do not read holdout certificate/BOQ targets
- Do not commit company financial records or real drawing overlays
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate
python -m dyar_ai_engine doctor
python -m dyar_ai_engine drawings --synthetic
python -m pytest
python -m ruff check src tests
```

- Drawing extraction: [DRAWING_EXTRACTION_REPORT.md](DRAWING_EXTRACTION_REPORT.md)
- Financial engine: [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md)
- ETL: [ETL.md](ETL.md)
- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Tests (this checkpoint)

- `python -m pytest` — drawing + prior phases
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine drawings --synthetic` — vector pypdf; verified on SYNTHETIC golden; stdout has counts only

## What is already true

- Drive ingest, holdout-locked audit, canonical ETL, Decimal financial engine (Phase 0B–2)
- Vector-first PDF drawing extraction with scale from written dimensions
- Duplicate floor/ceiling counting by `space_key`
- DXF/IFC adapters are interfaces only
- Overlays under `$DYAR_ARTIFACT_ROOT/drawings/overlays/` (gitignored)
- Synthetic goldens only; company drawings stay out of git

## Real dataset

**Not synced.** Do not fabricate real-project findings. Do not commit datasets or overlay PNGs of real plans.

## Next

Owner-approved next phase as specified at the time (roadmap catalog matching / training remain later). Holdout stays locked. No training. PyMuPDF stays off unless legal review accepts AGPL. Financial defaults in [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md) still need accountant sign-off.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
