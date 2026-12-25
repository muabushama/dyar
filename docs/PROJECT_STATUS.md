# DYAR project status

Checkpoint for agents. Details live in the linked docs — do not copy them here.

## Completed (on `main` unless noted)

| Phase | What | Canonical |
| --- | --- | --- |
| Foundation | Auth, RBAC, migrations `000`–`007` | `AGENTS.md`, `docs/AUTHORIZATION_ARCHITECTURE.md` |
| Phase 3 CRM | Customers, leads, scopes, `008` | `docs/CRM_INTEGRATION_CONTRACTS.md`, `docs/PHASE3_CRM_VERIFICATION.md` |
| Phase 3.5 / 3.9 | UX, cache, realtime restore, `009`–`010` | `docs/PHASE3_5_VERIFICATION.md`, `docs/NETWORK_AND_PERFORMANCE_POLICY.md` |

`docs/IMPLEMENTATION_PROGRESS.md` is the older `main` snapshot (2026-12-22).

## Current

**Phase 4 — Technical Office** on `feature/technical-office`. Draft PR: https://github.com/muabushama/dyar/pull/11

Presentation must match Stitch project `9430699551433759440` (TO-D01–D25 / TO-M01–M12). See `docs/technical-office/DESIGN_REFERENCES.md`.

Isolated loopback Postgres + six `/api/tech/*` tabs verified locally. Additive `011_technical_office.sql` is **not** in production `REQUIRED_MIGRATIONS`. Reports: `docs/technical-office/`.

## Blockers / owner-only

- Do not merge PR #11, deploy Hostinger, or apply `011` to production.
- Native CAD preview and AI quantity estimation: out of scope.
- Hostinger `DYAR_FILE_STORAGE_DIR` is documented in `docs/technical-office/STORAGE.md` only.

## Later (not this branch)

`docs/NEXT_PHASE_BACKLOG.md` (forms/UX) and remaining ERP modules. Accounting posting policies are not invented here.
