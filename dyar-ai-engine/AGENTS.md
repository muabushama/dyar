# AGENTS.md — DYAR AI Engine

Scoped contract for work **inside `dyar-ai-engine/` only**. Root `AGENTS.md` remains the ERP contract and is out of scope here.

## Isolation

- Independently executable Python 3.12 app. CPU-first.
- No ERP integration, no Express `/api` changes, no Next.js, no Supabase, no Hostinger, no production access.
- No Docker requirement. No paid APIs. Phase 7 trains only on development LOPO; holdout stays locked.
- No external vision APIs. Company documents must not be sent to another provider.
- Never invent waste percentages, hidden service dimensions, or current market prices.
- Never commit confidential price books, `*.sqlite` rate files, trained models, or private feature tables.
- Drive ingest uses the official read-only Google Drive API and env secrets only.
  Folder id `16FMoe27h_M9WoILMcknhP5uMkohBzmqc`. Stop before real access if
  credentials are missing. Never make the original folder public. Never log
  secrets or confidential file contents. Never commit datasets.

## Branch

- Authorized branch: `feature/dyar-ai-engine`.
- Never push, merge, or modify `main`. Never force-push. Never change the default branch.

## Data

- Store raw data, artifacts, models, and confidential processed files **outside git** (`DYAR_DATA_ROOT`, `DYAR_ARTIFACT_ROOT`).
- Tests use **synthetic fixtures only**.
- Never commit `.env`, service-account JSON, or real customer/project files.
- Missing quantities, prices, or payments stay missing. Never fabricate. Never substitute zero.

## Numbers

- Money: `decimal.Decimal` only. Reject `float`.
- Every numeric claim is `measured`, `predicted`, or `actual`, with provenance.
- AI quantities are drafts until a human workflow approves them. This package does not approve commercial decisions.

## PDF

- Default backend: `pypdf` (BSD). Replaceable via `DYAR_PDF_BACKEND`.
- PyMuPDF is AGPL-3.0 and is **not** a default dependency. Optional extra `pdf-pymupdf` requires an explicit license decision and `DYAR_ACCEPT_PYMUPDF_AGPL=1`.

## Commands

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -U pip
python -m pip install -e ".[dev]"
python -m dyar_ai_engine doctor
python -m dyar_ai_engine discover
python -m dyar_ai_engine sync
python -m dyar_ai_engine audit --synthetic
python -m dyar_ai_engine etl --synthetic
python -m dyar_ai_engine finance --synthetic
python -m dyar_ai_engine drawings --synthetic
python -m dyar_ai_engine vision --synthetic
python -m dyar_ai_engine quantities --synthetic
python -m dyar_ai_engine pricing --synthetic
python -m dyar_ai_engine train --synthetic
python -m pytest
python -m ruff check src tests
```

## Do not

- Modify files outside `dyar-ai-engine/` unless a root ignore is strictly required.
- Unlock holdout, commit models, or wire FastAPI into the ERP.
- Bypass Drive 403 errors or use gdown on the confidential folder.
- Install commercial 3D software (3ds Max, V-Ray, Autodesk).

