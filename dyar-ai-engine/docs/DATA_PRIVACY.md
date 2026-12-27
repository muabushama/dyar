# Data privacy and exclusion policy

## Source of truth (read-only ingest in Phase 0B)

Google Drive folder id **`16FMoe27h_M9WoILMcknhP5uMkohBzmqc`** is the dataset source of truth. Fetch only with the official Drive API, a Viewer-only service account, and env secrets. If credentials are missing, the CLI prints owner setup steps and **does not** call Google. Never make the folder public. Never log file bytes or the service-account private key. Private manifests live under `DYAR_ARTIFACT_ROOT`. See [DATASET_SETUP.md](DATASET_SETUP.md).

## Store data outside git

| Env placeholder | Purpose |
| --- | --- |
| `DYAR_DRIVE_FOLDER_ID` | Empty in `.env.example` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Empty; path to a key that must never be committed |
| `DYAR_DATA_ROOT` | Raw / processed working tree |
| `DYAR_ARTIFACT_ROOT` | Models, SQLite indexes, ETL tables, finance traces, drawing overlays, quantity traces, private price books, training dumps, evaluation dumps |

`.env.example` contains **empty** values only.

## Must not enter git or Cursor index

- Raw Drive copies, customer drawings, BOQs, photos, contracts
- Confidential processed extracts (including `etl/v1` JSONL/Parquet, finance traces, drawing overlays, vision page PNGs, and `train/v1` feature tables)
- Real engineering drawings, 3D renders, overlay PNGs, DXF/IFC of customer projects
- Company financial records, payment certificates, confidential price books, and real rates/amounts
- Service-account JSON, `.env`, keys
- Trained models (`*.cbm`, `*.joblib`, `*.pkl`, `*.pt`, `*.onnx`)
- SQLite DBs (including `price_book.sqlite`) and run artifacts

Enforced by `dyar-ai-engine/.gitignore`, `dyar-ai-engine/.cursorignore`, and `dyar_ai_engine.privacy`.

## Allowed in git

- Code, docs, configs
- **Synthetic** fixtures under `tests/fixtures/synthetic/` labelled `SYNTHETIC` / `SYNTH-VILLA-001`

## Handling rules

- Do not log prices, payments, or personal phone numbers
- Do not substitute `0` for unauthorized or missing financial fields
- Engine output is a draft; ERP workflow (later) remains the approval path
- Public GitHub: never commit confidential files even “temporarily”
