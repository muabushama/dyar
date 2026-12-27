# Real dataset audit (sanitized)

**Status: not run.** Real Drive access stopped before any Google API call.

Branch: `feature/dyar-ai-engine`. Checkpoint at start: `8a1adddb`. No synthetic fallback. Holdout not unlocked.

## Authentication blocker

`python -m dyar_ai_engine doctor` reported `drive_ingest_ready: false` and `drive_credentials_present: false`.

`python -m dyar_ai_engine discover` exited **3** with:

`Missing required environment: GOOGLE_SERVICE_ACCOUNT_JSON, DYAR_DRIVE_FOLDER_ID`

No service-account JSON was parsed. No `client_email` was available. Folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc` was **not** contacted. Viewer share could not be verified.

`DYAR_DATA_ROOT` and `DYAR_ARTIFACT_ROOT` were set to `/tmp/...` paths on this VM. Those trees contain leftover **SYNTHETIC** audit fixtures only (not a Drive sync). They are not a real DYAR corpus.

## What was not inspected

TXT metadata, 2D PDFs, 3D renders, XLSX certificates, formulas, contracted/executed quantities, costs, rates, variations, discounts, payments, duplicates, and target leakage were **not** read from real projects.

## Counts

| Item | Value |
| --- | --- |
| Real projects discovered | **unknown** (Drive not contacted) |
| Real files downloaded | **0** |
| Development audit issues | **not computed** |
