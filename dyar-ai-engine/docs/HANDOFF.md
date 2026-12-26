# Handoff — Phase 0C

## For the next agent

You are taking over **DYAR AI Engine** after Phase **0B** (Drive ingest) and Phase **0C** (historical audit pipeline).

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not train models
- Do not read holdout certificate targets
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate   # or bash scripts/setup.sh
python -m dyar_ai_engine doctor
python -m dyar_ai_engine discover   # needs secrets; otherwise prints owner setup
python -m dyar_ai_engine sync
python -m dyar_ai_engine audit --synthetic
python -m pytest
python -m ruff check src tests
```

- Drive setup: [DATASET_SETUP.md](DATASET_SETUP.md)
- Sanitized audit: [DATA_AUDIT_SUMMARY.md](DATA_AUDIT_SUMMARY.md), [DATASET_READINESS.md](DATASET_READINESS.md), [DATA_QUALITY_ISSUES.md](DATA_QUALITY_ISSUES.md)

## Tests (this checkpoint)

- `python -m pytest` — 85 passed
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine doctor` — Phase 0C, CPU, pypdf, Drive ingest not ready
- `python -m dyar_ai_engine audit --synthetic` — holdout locked, originals unmodified

## What is already true

- Read-only Drive adapter + mocked API tests (no real Google call without secrets)
- Versioned private manifests
- Anonymous project ids, duplicate detection, deterministic holdout lock **before** target reads
- Development-only XLSX/PDF audit; holdout targets blocked
- Detailed reports only under `DYAR_ARTIFACT_ROOT`

## Real dataset

**Not synced.** `GOOGLE_SERVICE_ACCOUNT_JSON` was absent. Owner must follow DATASET_SETUP, then re-run discover/sync/audit. Do not fabricate real-project findings.

## Next

Owner-approved Phase 1 (document classification / tabular extraction on synthetic then sampled **development** files). Holdout stays locked.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.
