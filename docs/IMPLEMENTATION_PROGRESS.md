# DYAR implementation progress — 2026-12-21

## Completed

- Feature branch `feature/database-architecture-v02` created from `main`.
- Recoverable logical backup written to gitignored `backups/2026-12-21T20-42-05-118Z/` and verified against a second live read (schema catalog, functions, triggers, indexes, grants, RLS policies, and per-table SHA-256 of rows). Row counts alone were not the only check.
- Confirmed connected database is DYAR project `scscsyshotnwjnunoswa` via pooler. Direct host `db.scscsyshotnwjnunoswa.supabase.co` does not resolve from this machine. Not icheck.
- Auth/RBAC code, SQL migrations, login UI, admin UI, session middleware, permission catalog, audit trail, and security unit tests added in the repo.

## Blocked

- **DDL cannot run as `dyar_api`.** `has_schema_privilege(public, CREATE) = false` and `CREATE SCHEMA` is denied. Additive `CREATE TABLE` failed with `permission denied for schema public`.
- Operator action required: run [SUPABASE_GRANT_CREATE.sql](SUPABASE_GRANT_CREATE.sql) as the **postgres** role in the DYAR Supabase SQL editor, then `npm run migrate --prefix server`.
- Until that grant exists, live tables `users`, `roles`, `permissions`, etc. are **not** on the database. Login and admin APIs will fail at runtime.

## Not done yet (waiting on DDL)

- Live mapping of `app_accounts` → `users`.
- Idempotent customer backfill (phone-normalized, no blind 1:1 lead duplication).
- Remaining ERD v0.2 domains (procurement, journals, AI, workflow cases).
- Isolated Docker tests (Docker unavailable, as specified).

## Intentionally not done

- No push to `main`.
- No Hostinger deploy.
- No drop/truncate of existing tables.
- Demo password `Dyar@2026` is rejected by the new login API unless `DYAR_ALLOW_DEMO_LOGIN=1`.
