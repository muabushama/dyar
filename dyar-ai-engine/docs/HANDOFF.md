# Handoff — Phase 6.5 (extraction recovery complete, training NO-GO)

## For the next agent

You are taking over **DYAR AI Engine** after **Phase 6.5 real-data extraction repair**. Parsers, taxonomy, ZIP safety, and geometry gates were updated and rerun on authorized development files. Phase 7 training **did not run**. Phase 8 **did not start**.

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not start Phase 7 training or Phase 8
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
Holdout targets stayed sealed.  
Real training was **not** started.

Readiness (all **NO-GO**):

- Item detection training
- Quantity prediction training
- Cost forecasting
- Financial reconciliation
- Complete Phase 7 training

## How to run (do not train)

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

Do **not** pass `--synthetic` on the real-data path.  
Do **not** run `train` until the owner reviews [REAL_DATASET_READINESS_V2.md](REAL_DATASET_READINESS_V2.md).

- Root cause: [REAL_DATA_ROOT_CAUSE_ANALYSIS.md](REAL_DATA_ROOT_CAUSE_ANALYSIS.md)
- Extraction: [REAL_EXTRACTION_IMPROVEMENT_REPORT.md](REAL_EXTRACTION_IMPROVEMENT_REPORT.md)
- Before/after: [REAL_DATASET_BEFORE_AFTER.md](REAL_DATASET_BEFORE_AFTER.md)
- Readiness v2: [REAL_DATASET_READINESS_V2.md](REAL_DATASET_READINESS_V2.md)
- Owner gaps: [OWNER_DATA_REQUIREMENTS.md](OWNER_DATA_REQUIREMENTS.md)

## Deploy risk

GitHub Actions workflows: **none**. Hostinger deploys **`main` only**.
