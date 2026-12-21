# AGENTS.md — DYAR

Bilingual construction ERP. Next.js 15 UI + Express API + `pg` against Supabase Postgres.

## Authorized database

- Project ref: `jhifebtucmakeugwophu` (strict equality in `server/src/project.ts`)
- Never connect to retired `scscsyshotnwjnunoswa` or icheck
- Migrator: `DATABASE_MIGRATION_URL` / `DATABASE_URL` as the `postgres` pooler user
- Runtime: `DATABASE_RUNTIME_URL` as `dyar_runtime.{projectRef}` — no schema CREATE
- TLS: `rejectUnauthorized: true`, TLSv1.2, SNI = pooler host

## Auth and authorization

- Sessions: httpOnly `dyar_sid` plus optional Bearer of the same session token
- Permissions reload from the database on every request
- Deny overrides grant; missing permission denies
- Financial codes (`finance.*`, `accounting.*`, `hr.payroll.approve`) are configurable and not implied by `finance_mgr`
- Last active non-synthetic root cannot be deactivated
- Demo password `Dyar@2026` is always rejected
- Client-visible API keys are not an authorization mechanism

## Money

PostgreSQL `NUMERIC` stays a string. Arithmetic uses BigInt scaled integers in `server/src/money.ts` and `lib/money.ts`.

## Do not

- Deploy to Hostinger or merge to `main` from this feature work
- Drop/truncate production data
- Print or commit secrets (`.env`, invite tokens)
- Grant `CREATE` on `public` to `dyar_runtime`
- Invent accounting posting policies
