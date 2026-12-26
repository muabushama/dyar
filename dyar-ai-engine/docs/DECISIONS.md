# Decisions (Phase 0A)

## ADR-001 — Isolated Python package

**Decision:** All AI engine code lives in `dyar-ai-engine/` and is independently executable.

**Why:** Protect the ERP deploy path (Hostinger auto-deploys `main`) and keep RBAC/money rules out of an experimental stack.

## ADR-002 — Branch `feature/dyar-ai-engine`

**Decision:** Development target and only integration base is `feature/dyar-ai-engine`. `feature/ai-engine` exists as an empty pointer at the same SHA as `main` and is not used for commits.

**Why:** Owner instruction. Never push `main`. Never change the default branch.

## ADR-003 — PDF backend is replaceable; PyMuPDF is not default

**Decision:** Default backend is `pypdf` (BSD). PyMuPDF (AGPL-3.0) is optional extra `pdf-pymupdf` and requires `DYAR_ACCEPT_PYMUPDF_AGPL=1`.

**Why:** This GitHub repository is public. Bundling AGPL as a required dependency would license-infect the tree. A protocol (`PdfBackend`) keeps the door open.

## ADR-004 — Data outside git; Drive download disabled

**Decision:** CLI ingest raises `DriveDownloadForbiddenError`. Folder id is documented, not fetched.

**Why:** Confidential construction files must not land in a public repo or agent checkout by accident.

## ADR-005 — Decimal money; three observation kinds

**Decision:** `parse_money` rejects floats. Models use `measured | predicted | actual`. Missing ≠ zero.

**Why:** Matches ERP money discipline and ERD rule that AI quantities are drafts with measurement basis.

## ADR-006 — SQLite local index, not Supabase

**Decision:** Phase 0A persistence is stdlib sqlite3 for an artifact index only.

**Why:** No production database access authorized.

## ADR-007 — CPU stack including CatBoost/sklearn, no training

**Decision:** Libraries are installed for import/smoke tests. Training commands are not provided in 0A.

**Why:** Owner: do not train models yet.

## ADR-008 — FastAPI and Streamlit are stubs

**Decision:** FastAPI exposes `/health` with `erp_integration: false`. Streamlit shows a synthetic-only banner.

**Why:** Dependencies were requested now; wiring to ERP was forbidden.

## ADR-009 — opencv-python-headless

**Decision:** Use the headless wheel.

**Why:** CPU/server environment; no GUI.
