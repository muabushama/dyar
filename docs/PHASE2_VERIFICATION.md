# Phase 2 verification report — 2026-12-21

Authorized project: `jhifebtucmakeugwophu`. Retired project was not contacted.

## Completed

- Verified 101 public tables against ERD v0.2 (logical `accounts` lives as `gl_accounts`; prototype bigint tables kept).
- Migrations `000`–`007` applied; 198 foreign keys; RLS + `deny_anon_authenticated` on every public table; no `anon`/`authenticated`/`PUBLIC` table grants.
- 9 seeded roles + 87 permissions; mapped users present; `admin` is the active root.
- Session-only API; demo password rejected; last-root trigger enforced.
- `dyar_runtime` LOGIN role has DML, no schema CREATE; migrator stays on `postgres`.
- TLS verification uses the bundled Supabase 2021 CA (`rejectUnauthorized: true`).
- NUMERIC money stays decimal strings; arithmetic uses BigInt.
- `/api/state` is permission-checked, capped at 100 rows, scoped, and redacts financial/payroll fields.

## Tests

| Suite | Result |
| --- | --- |
| `npm run test:auth --prefix server` | 5 passed (resolver, demo password, redaction, money precision, project-ref strict) |
| `npm run test:phase2 --prefix server` | 22 passed (sessions, RBAC, financial redaction, grants/denials, last root, audit, decimal insert, runtime role) |
| `npx tsc --noEmit` (server) | passed |
| `npx tsc --noEmit` (repo) | passed |
| `npm run build --prefix server` | passed |
| `npx next build` | passed |
| `npx eslint .` | 4 pre-existing `react-hooks/set-state-in-effect` errors in login/admin/projects screens (not introduced as API regressions) |

Failed tests: none after the RLS backend policy fix.

## Security findings (resolved in this phase)

1. Client-visible API key is no longer accepted.
2. Request-time DB user is `dyar_runtime`, not `postgres`.
3. NUMERIC no longer coerced to IEEE Number.
4. TLS certificate verification is on, pinned to Supabase Root/Intermediate 2021.
5. Project-ref guard uses strict 20-character equality.
6. Data API remains blocked by RLS deny policies for `anon`/`authenticated`.

## Unresolved blockers

None for development on this branch.

## Not in scope

- Hostinger deploy and merge to `main`
- Accounting posting rules (still an open product question, not invented here)
- Enabling login for mapped non-root users (they stay `login_enabled=false` until an admin reset)

## Development readiness

Yes, against `jhifebtucmakeugwophu` with `DATABASE_RUNTIME_URL`. Start `npm run dev:api` then `npm run dev`. Log in as the bootstrapped root using the gitignored `DYAR_BOOTSTRAP_ADMIN_PASSWORD`.
