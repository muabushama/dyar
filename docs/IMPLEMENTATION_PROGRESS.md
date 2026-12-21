# DYAR implementation progress — 2026-12-21

## Authorized database

- Project reference: `jhifebtucmakeugwophu`
- Retired (must not be used): `scscsyshotnwjnunoswa`
- Connection: `pg` Pool via `server/.env` `DATABASE_URL`, fallback `DATABASE_URL_POOLER`
- Guard: `server/src/project.ts` refuses icheck and the retired project

## Completed

- Feature branch `feature/database-architecture-v02` created from `main`.
- Recoverable logical backup of the retired prototype DB written to gitignored `backups/2026-12-21T20-42-05-118Z/`.
- Auth/RBAC code, SQL migrations, login UI, admin UI, session middleware, permission catalog, audit trail, and security unit tests added in the repo.
- New DYAR database verified read-only as `postgres` with `CREATE` on `public`.
- Migrations `000`–`006` applied on `jhifebtucmakeugwophu`: prototype core, auth/RBAC, CRM/inventory, remaining ERD v0.2 domains.

## Intentionally not done

- No push to `main`.
- No Hostinger deploy.
- No drop/truncate of existing tables.
- Demo password `Dyar@2026` is rejected by the new login API unless `DYAR_ALLOW_DEMO_LOGIN=1`.
- Accounting posting rules are not encoded.
