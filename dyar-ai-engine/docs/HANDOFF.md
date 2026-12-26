# Handoff — Phase 1

## For the next agent

You are taking over **DYAR AI Engine** after Phase **1** (dataset engineering / canonical ETL).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not train models
- Do not read holdout certificate/BOQ targets
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate   # or bash scripts/setup.sh
python -m dyar_ai_engine doctor
python -m dyar_ai_engine discover   # needs secrets; otherwise prints owner setup
python -m dyar_ai_engine sync
python -m dyar_ai_engine audit --synthetic
python -m dyar_ai_engine etl --synthetic
python -m pytest
python -m ruff check src tests
```

- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)
- ETL rules: [ETL.md](ETL.md)
- Canonical tables: [DATA_SCHEMA.md](DATA_SCHEMA.md)
- Sanitized audit: [DATA_AUDIT_SUMMARY.md](DATA_AUDIT_SUMMARY.md), [DATASET_READINESS.md](DATASET_READINESS.md)

## Tests (this checkpoint)

- `python -m pytest` — 100 passed
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine doctor` — Phase 1, CPU, pypdf, Drive ingest not ready
- `python -m dyar_ai_engine etl --synthetic` — holdout targets unused, no training

## What is already true

- Read-only Drive adapter + mocked API tests
- Anonymous project ids, duplicate detection, deterministic holdout lock **before** target reads
- Canonical ETL (pandas / Pydantic / openpyxl) into JSONL + Parquet under `DYAR_ARTIFACT_ROOT/etl/v1/`
- Presence: present / zero / missing / unknown / na
- Spec-aware BOQ taxonomy (ceramic 60x60 ≠ 30x30 ≠ porcelain)
- Project-wide quantities stay `project_scope` (`room_id` null)
- Fold vocabularies fit development projects only

## Real dataset

**Not synced.** `GOOGLE_SERVICE_ACCOUNT_JSON` was absent. Owner must follow DATASET_SETUP, then re-run discover/sync/audit/etl. Do not fabricate real-project findings. Do not commit datasets.

## Next

Owner-approved Phase 2 (2D drawing geometry and measured takeoff drafts) on **development** files only. Holdout stays locked. No training.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
