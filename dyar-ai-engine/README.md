# DYAR AI Engine

Isolated Python 3.12 application for construction quantity takeoff, drawing understanding, and estimation. **Phase 0A is scaffold only.**

This directory is not the ERP. It does not talk to Supabase, Hostinger, or the Next.js/Express app. FastAPI exists as a future integration stub.

## Status

Phase **0A** — project bootstrap, CLI, synthetic fixtures, documentation. No real dataset download. No model training.

Authorized git branch: `feature/dyar-ai-engine`. Do not push `main`.

## Environment

- Python **3.12**
- CPU-first (no GPU required)
- Data and artifacts **outside git** (`DYAR_DATA_ROOT`, `DYAR_ARTIFACT_ROOT`)

Google Drive folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc` is the documented source of truth for later phases. **Phase 0A does not download it.**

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
python -m dyar_ai_engine ingest --drive   # always refused in Phase 0A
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
| [docs/DATA_PRIVACY.md](docs/DATA_PRIVACY.md) | Exclusion policy |
| [docs/EVALUATION_PROTOCOL.md](docs/EVALUATION_PROTOCOL.md) | How models will be judged |
| [docs/ENGINEERING_RULES.md](docs/ENGINEERING_RULES.md) | Hard constraints |
| [docs/3D_ENGINE_ARCHITECTURE.md](docs/3D_ENGINE_ARCHITECTURE.md) | Future 3D hooks |
| [docs/DECISIONS.md](docs/DECISIONS.md) | ADRs |
| [docs/HANDOFF.md](docs/HANDOFF.md) | Next agent |
| [docs/PHASE_STATUS.md](docs/PHASE_STATUS.md) | Checkpoint |
| [AGENTS.md](AGENTS.md) | Scoped agent contract |
