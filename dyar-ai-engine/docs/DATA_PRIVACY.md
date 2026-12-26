# Data privacy and exclusion policy

## Source of truth (do not fetch in Phase 0A)

Google Drive folder id **`16FMoe27h_M9WoILMcknhP5uMkohBzmqc`** is documented as the dataset source of truth. The CLI raises `DriveDownloadForbiddenError` if ingest is attempted.

## Store data outside git

| Env placeholder | Purpose |
| --- | --- |
| `DYAR_DRIVE_FOLDER_ID` | Empty in `.env.example` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Empty; path to a key that must never be committed |
| `DYAR_DATA_ROOT` | Raw / processed working tree |
| `DYAR_ARTIFACT_ROOT` | Models, SQLite indexes, evaluation dumps |

`.env.example` contains **empty** values only.

## Must not enter git or Cursor index

- Raw Drive copies, customer drawings, BOQs, photos, contracts
- Confidential processed extracts
- Service-account JSON, `.env`, keys
- Trained models (`*.cbm`, `*.joblib`, `*.pkl`, `*.pt`, `*.onnx`)
- SQLite DBs and run artifacts

Enforced by `dyar-ai-engine/.gitignore`, `dyar-ai-engine/.cursorignore`, and `dyar_ai_engine.privacy`.

## Allowed in git

- Code, docs, configs
- **Synthetic** fixtures under `tests/fixtures/synthetic/` labelled `SYNTHETIC` / `SYNTH-VILLA-001`

## Handling rules

- Do not log prices, payments, or personal phone numbers
- Do not substitute `0` for unauthorized or missing financial fields
- Engine output is a draft; ERP workflow (later) remains the approval path
- Public GitHub: never commit confidential files even “temporarily”
