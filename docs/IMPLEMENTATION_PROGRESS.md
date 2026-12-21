# DYAR implementation progress — 2026-12-21 (Phase 2)

## Authorized database

- Project reference: `jhifebtucmakeugwophu`
- Retired (must not be used): `scscsyshotnwjnunoswa`
- Migrator: `DATABASE_MIGRATION_URL` / `DATABASE_URL` as `postgres.{ref}`
- Runtime: `DATABASE_RUNTIME_URL` as `dyar_runtime.{ref}`
- Guard: strict 20-character project-ref equality in `server/src/project.ts`

## Completed

- Feature branch `feature/database-architecture-v02`
- Recoverable logical backup of the retired prototype DB in gitignored `backups/`
- Auth/RBAC, SQL migrations `000`–`007`, login UI, admin UI, session middleware, permission catalog, audit trail
- 101 public tables, 9 seeded roles, 87 permissions, WH-OCT / WH-TAG
- Session-only API (no client-visible API key)
- Least-privilege `dyar_runtime` (no schema CREATE), TLS verification, NUMERIC as decimal strings
- Paginated/scoped `/api/state` with financial field redaction
- Unit tests: 5 passed (`npm run test:auth --prefix server`)
- Live Phase 2 tests: 22 passed (`npm run test:phase2 --prefix server`)
- Verification write-up: [PHASE2_VERIFICATION.md](PHASE2_VERIFICATION.md)

## Intentionally not done

- No push to `main`
- No Hostinger deploy
- No drop/truncate of existing business tables
- Accounting posting rules are not encoded
