# Handoff — Phase 7 (real-data recovery complete, training NO-GO)

## For the next agent

You are taking over **DYAR AI Engine** after a **real-dataset recovery**. Drive sync, holdout lock, audit, ETL, and phases 1–6 ran on actual company files. Phase 7 training **did not run**.

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not start Phase 8
- Do not fall back to synthetic training when the owner asked for real data
- Do not unlock holdout
- Do not commit datasets, models, or secrets
- Do not touch ERP files

## This run

| Variable | This pod |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | present |
| `DYAR_DRIVE_FOLDER_ID` | present |
| `DYAR_DATA_ROOT` | present; Windows VM used a dedicated absolute directory outside git |
| `DYAR_ARTIFACT_ROOT` | present; Windows VM used a dedicated absolute directory outside git |

`doctor`: `drive_ingest_ready=true`.  
Drive folder `[REDACTED]` was listed read-only.  
Holdout targets stayed sealed.  
Real training was **not** started.

## How to run (do not train until the owner approves)

```bash
cd dyar-ai-engine
python -m dyar_ai_engine doctor
python -m dyar_ai_engine discover
python -m dyar_ai_engine sync --development-only
python -m dyar_ai_engine audit
python -m dyar_ai_engine etl
python -m pytest
python -m ruff check src tests
```

Do **not** pass `--synthetic` on the real-data recovery path.  
Do **not** run `train` until the owner reviews [REAL_DATASET_READINESS.md](REAL_DATASET_READINESS.md).

- Real recovery: [REAL_DATASET_READINESS.md](REAL_DATASET_READINESS.md)
- Audit: [REAL_DATASET_AUDIT.md](REAL_DATASET_AUDIT.md)
- Pipeline: [REAL_PIPELINE_VALIDATION.md](REAL_PIPELINE_VALIDATION.md)
- Setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Deploy risk

GitHub Actions workflows: **none**. Hostinger deploys **`main` only**.
