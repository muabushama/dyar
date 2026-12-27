# Handoff — Phase 7 (real-data recovery blocked)

## For the next agent

You are taking over **DYAR AI Engine** after a **failed real-dataset recovery**. Phase 7 training **code** exists (`8a1adddb` and later sanitized reports). Real Drive sync and real training **did not run**.

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not start Phase 8
- Do not fall back to synthetic training when the owner asked for real data
- Do not unlock holdout
- Do not commit datasets, models, or secrets
- Do not touch ERP files

## Exact auth blocker (this run)

Process environment in the Cloud Agent pod:

| Variable | This pod |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | **missing** |
| `DYAR_DRIVE_FOLDER_ID` | **missing** |
| `DYAR_DATA_ROOT` | set (`/tmp/dyar-audit-data`, synthetic leftovers) |
| `DYAR_ARTIFACT_ROOT` | set (`/tmp/dyar-audit-art`, not durable) |

`doctor`: `drive_ingest_ready=false`, `drive_credentials_present=false`.  
`discover`: exit 3, no Google call.

Cloud environment `environment.json` is `{}`. App Secrets list is empty. Dashboard environment: https://cursor.com/dashboard/cloud-agents/environments/e/2df9980d-0157-11f2-88af-d6c969ff3bb3

Owner must set **Cloud Agent environment** secrets (new pod required after adding them), share folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc` with the service account as Viewer, then re-run discover → sync → audit → ETL → real LOPO.

## How to run (after secrets exist)

```bash
cd dyar-ai-engine
source .venv/bin/activate
python -m dyar_ai_engine doctor
python -m dyar_ai_engine discover
python -m dyar_ai_engine sync
python -m dyar_ai_engine audit
python -m dyar_ai_engine etl
python -m pytest
python -m ruff check src tests
```

Do **not** pass `--synthetic` on the real-data recovery path.

- Real recovery: [REAL_DATASET_READINESS.md](REAL_DATASET_READINESS.md)
- Setup: [DATASET_SETUP.md](DATASET_SETUP.md)

## Deploy risk

GitHub Actions workflows: **none**. Hostinger deploys **`main` only**.
