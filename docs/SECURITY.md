# Security

## Authorization boundary

| Layer | What it does |
| --- | --- |
| Express session + permission resolver | Required for every `/api/*` route except login, forgot/reset-password, and `/health` |
| Supabase RLS `deny_anon_authenticated` | Blocks Data API `anon` / `authenticated` |
| `dyar_runtime` Postgres role | Least-privilege DML at request time; no schema CREATE |
| `postgres` via `DATABASE_MIGRATION_URL` | Migrations and bootstrap only |

RLS does **not** enforce per-application-user permissions because the backend uses a shared runtime role. Application authz is in Express.

## Session model

- Cookie `dyar_sid` (httpOnly, SameSite=Lax) is canonical on same origin.
- Login JSON may also return the raw session token so the local Next.js `:3000` → API `:4000` cross-origin fetch can send `Authorization: Bearer`. That is a session credential, not an API secret.
- `x-api-key` / `NEXT_PUBLIC_API_SECRET` / `DYAR_API_SECRET` are not accepted as authorization.

## Database credentials

- Runtime URL user must start with `dyar_runtime.`
- Migrator and runtime passwords live only in gitignored `server/.env`
- TLS certificate verification is enabled (`rejectUnauthorized: true`)

## Remaining risks

1. Shared runtime role means a SQL injection in the API would still run as `dyar_runtime` (DML, no CREATE). Parameterized queries are required.
2. In-memory Bearer token is XSS-sensitive on the local cross-origin setup; production same-origin cookie is preferred.
3. Root bootstrap password, if generated, is written only to gitignored `server/.env`.
4. Prototype `app_accounts` demo hashes remain; the login API still rejects the demo password.

## Tests

- `npm run test:auth --prefix server` — permission deny-overrides, demo password, audit redaction, money precision, project-ref guard
- `npm run test:client-ip --prefix server` — Next adapter has no socket; client IP is the TCP peer and `X-Forwarded-For` is ignored unless `DYAR_TRUST_PROXY` is set
- `npm run test:phase2 --prefix server` — live session, RBAC, financial redaction, runtime role, decimal insert
