# DYAR AI Engine

Isolated Python 3.12 application for construction quantity takeoff, drawing understanding, and estimation. **Phase 7 adds CPU LOPO training on development projects.**

This directory is not the ERP. It does not talk to Supabase, Hostinger, or the Next.js/Express app. FastAPI exists as a future integration stub.

## Status

Phase **7** — Drive ingest + audit + ETL + Decimal finance + 2D drawings + local design vision + QS rules + independent pricing + CPU training (synthetic until secrets exist). Holdout locked. No remote vision APIs. No models or confidential books in git.

Authorized git branch: `feature/dyar-ai-engine`. Do not push `main`.

## Environment

- Python **3.12**
- CPU-first (no GPU required)
- Data and artifacts **outside git** (`DYAR_DATA_ROOT`, `DYAR_ARTIFACT_ROOT`)

Google Drive folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc` is the source of truth. Ingest is read-only and secret-gated. See [docs/DATASET_SETUP.md](docs/DATASET_SETUP.md).

## Setup

Debian/Ubuntu needs `python3.12-venv` (`ensurepip`) before the venv step.

```bash
cd dyar-ai-engine
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -U pip
python -m pip install -r requirements.lock
python -m pip install -e ".[dev]" --no-deps
cp .env.example .env
python -m dyar_ai_engine doctor
python -m pytest
python -m ruff check src tests
```

Or: `bash scripts/setup.sh`

## CLI

```bash
python -m dyar_ai_engine version
python -m dyar_ai_engine doctor
python -m dyar_ai_engine status
python -m dyar_ai_engine parts
python -m dyar_ai_engine fixtures --out artifacts/synthetic
python -m dyar_ai_engine discover         # inventory; needs secrets
python -m dyar_ai_engine sync             # validated download; needs secrets
python -m dyar_ai_engine ingest --drive   # alias for sync
python -m dyar_ai_engine audit --synthetic
python -m dyar_ai_engine etl --synthetic
python -m dyar_ai_engine finance --synthetic
python -m dyar_ai_engine drawings --synthetic
python -m dyar_ai_engine vision --synthetic
python -m dyar_ai_engine quantities --synthetic
python -m dyar_ai_engine pricing --synthetic
python -m dyar_ai_engine train --synthetic
python -m dyar_ai_engine vision-semantic --pilot   # local model; run scripts/fetch_vlm.sh first
python -m dyar_ai_engine vision-compare            # development A/B/C
```

Streamlit (scaffold, synthetic only):

```bash
python -m streamlit run src/dyar_ai_engine/ui/app.py
```

## Rules

- Money uses `decimal.Decimal`. Never `float`.
- Distinguish **measured / predicted / actual**. Missing is not zero. Never fabricate quantities, prices, or payments.
- Every number needs provenance.
- PyMuPDF is AGPL-3.0 and is **not** installed by default. See [docs/DECISIONS.md](docs/DECISIONS.md).

## Docs

| File | Topic |
| --- | --- |
| [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) | Why this package exists |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Hybrid 12-part design |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phases after 0A |
| [docs/DATA_SCHEMA.md](docs/DATA_SCHEMA.md) | Local models |
| [docs/ETL.md](docs/ETL.md) | Canonical ETL (Phase 1) |
| [docs/FINANCIAL_ENGINE_REPORT.md](docs/FINANCIAL_ENGINE_REPORT.md) | Decimal financial engine (Phase 2) |
| [docs/DRAWING_EXTRACTION_REPORT.md](docs/DRAWING_EXTRACTION_REPORT.md) | 2D vector drawing extraction (Phase 3) |
| [docs/DESIGN_VISION_REPORT.md](docs/DESIGN_VISION_REPORT.md) | Interior design vision (Phase 4) |
| [docs/QUANTITY_RULES_REPORT.md](docs/QUANTITY_RULES_REPORT.md) | Quantity surveying rules (Phase 5) |
| [docs/PRICING_ENGINE_REPORT.md](docs/PRICING_ENGINE_REPORT.md) | Independent pricing engine (Phase 6) |
| [docs/MODEL_TRAINING_REPORT.md](docs/MODEL_TRAINING_REPORT.md) | CPU LOPO training (Phase 7, synthetic) |
| [docs/REAL_DATASET_READINESS.md](docs/REAL_DATASET_READINESS.md) | Real Drive recovery status |
| [docs/DATA_PRIVACY.md](docs/DATA_PRIVACY.md) | Exclusion policy |
| [docs/EVALUATION_PROTOCOL.md](docs/EVALUATION_PROTOCOL.md) | How models will be judged |
| [docs/ENGINEERING_RULES.md](docs/ENGINEERING_RULES.md) | Hard constraints |
| [docs/3D_ENGINE_ARCHITECTURE.md](docs/3D_ENGINE_ARCHITECTURE.md) | Future 3D hooks |
| [docs/DECISIONS.md](docs/DECISIONS.md) | ADRs |
| [docs/DATASET_SETUP.md](docs/DATASET_SETUP.md) | Drive service-account setup |
| [docs/DATA_AUDIT_SUMMARY.md](docs/DATA_AUDIT_SUMMARY.md) | Sanitized audit counts |
| [docs/DATASET_READINESS.md](docs/DATASET_READINESS.md) | Training gates |
| [docs/DATA_QUALITY_ISSUES.md](docs/DATA_QUALITY_ISSUES.md) | Issue catalog |
| [docs/HANDOFF.md](docs/HANDOFF.md) | Next agent |
| [docs/PHASE_STATUS.md](docs/PHASE_STATUS.md) | Checkpoint |
| [AGENTS.md](AGENTS.md) | Scoped agent contract |
