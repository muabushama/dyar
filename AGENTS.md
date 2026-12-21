# AGENTS.md — DYAR

Bilingual construction ERP. Next.js 15 UI + Express API + `pg` against Supabase Postgres.

This file is the contract for Cursor, Codex, Grok, and human developers. Follow it for every future module.

## Authorized database

- Project ref: `jhifebtucmakeugwophu` (strict equality in `server/src/project.ts`)
- Never connect to retired `scscsyshotnwjnunoswa` or icheck
- Migrator: `DATABASE_MIGRATION_URL` / `DATABASE_URL` as the `postgres` pooler user
- Runtime: `DATABASE_RUNTIME_URL` as `dyar_runtime.{projectRef}` — no schema CREATE
- TLS: `rejectUnauthorized: true`, TLSv1.2, SNI = pooler host, CA in `server/certs/supabase-2021-ca.pem`

## Runtime vs migrations

Application startup (`server/src/index.ts`, `embedded.ts`, Next attach) uses **only** `DATABASE_RUNTIME_URL`.

- Never fall back to postgres / `DATABASE_URL` when runtime credentials are missing. Fail instead.
- Never run migrations during API startup.
- `npm run migrate --prefix server` is the explicit administrative migration command.
- `npm run bootstrap --prefix server` is the explicit administrator / account mapping command. It is not implied by startup.
- If required versions `000`–`008` are missing, startup must fail with a migrate instruction (`server/src/readiness.ts`).
- Production runtime must not require migration credentials.
- After root login is enabled, remove `DYAR_BOOTSTRAP_ADMIN_PASSWORD` from active configuration.

## Auth and authorization

Use the centralized stack. Do not invent a second login, API-key, or role check.

- Sessions: httpOnly `dyar_sid` (Secure in production, SameSite=Lax) plus optional Bearer of the same session token
- Return raw session tokens in JSON only outside production, or when `DYAR_RETURN_SESSION_TOKEN=1` for local development
- Cookie-authenticated mutations require CSRF Origin/Referer checks (`server/src/middleware/csrf.ts`). Bearer is exempt. Unknown Origin is rejected. Missing Origin fails closed in production
- Permissions reload from the database on every request
- Deny overrides grant; missing permission denies
- Register every new capability in `server/src/auth/catalog.ts` with a granular code (`module.action`). Seed it through a version-controlled migration. Do not infer financial access from `finance_mgr`
- Financial codes (`finance.*`, `accounting.*`, `hr.payroll.approve`) stay configurable by an authorized administrator
- Last active non-synthetic root cannot be deactivated, have protected permissions rewritten by a non-root, or have their password reset by a non-root
- Delegated administrators may only assign roles, permissions, and resource scopes they are authorized to delegate. They cannot raise their own effective privileges or remove a denial to obtain a permission they cannot delegate
- Demo password `Dyar@2026` is always rejected
- Client-visible API keys are not an authorization mechanism
- Login and password-reset endpoints are rate limited

### Record-level scopes

Module permission is not enough. Enforce project, warehouse, and department scopes on reads and writes.

| Scope | Meaning |
| --- | --- |
| `all_resources` | Unrestricted resource access |
| `assigned_projects` / `selected_projects` | Only those project ids (membership or explicit selection) |
| `all_warehouses` / `selected_warehouses` | Warehouse dimension |
| `own_department` / `selected_departments` | Department dimension |
| empty scopes | **Deny** access to any requested project, warehouse, or department. Never treat empty as “all” |
| missing required scope data | **Deny**. Do not silently grant unrestricted access |

Rules:

- Resolve ownership server-side. Never trust client-supplied project or warehouse identity as proof of access
- Apply resource filters in SQL **before** `LIMIT`/`OFFSET`, totals, and aggregates
- Apply the same filters to reports, exports, notifications, and analytics
- Reject writes that name or imply a resource outside the caller’s scope
- `isRoot` protects last-admin lockout; it is not a resource bypass unless `all_resources` is granted

Helpers: `server/src/auth/authorize.ts`, `server/src/auth/delegation.ts`.

## Data access conventions for new modules

1. Add or reuse permission codes; check them with `requirePermission` / `assertPermission`.
2. Resolve `resolveProjectAccess` / `resolveWarehouseAccess` and filter in SQL first.
3. Use `parsePage` / `pageResult` from `server/src/paging.ts` for list endpoints (`limit`, `offset`, `q`, `sort`, `dir`, `total`). Cap `limit` at 100.
4. Keep `GET /api/state` as a temporary capped compatibility payload for the current UI. Do not grow it into a full-system dump. New screens should call paginated module endpoints.
5. Parameterized SQL only (`$1`, `$2`, …). Never interpolate user input into identifiers except allowlisted sort columns.
6. Preserve append-only `audit_events`. Do not update or delete audit rows.
7. PostgreSQL `NUMERIC` stays a string. Arithmetic uses BigInt scaled integers in `server/src/money.ts` and `lib/money.ts`. Never convert money through `number`.
8. Never expose unauthorized financial fields in lists, details, exports, or aggregates. Redact or omit; do not return zeros as a substitute for hidden amounts when that would leak existence of privileged totals without permission.
9. Avoid full-state refreshes and N+1 queries. Load only the page the caller asked for.

## CRM conventions

- Canonical identity is `customers`. A new inquiry must not duplicate an existing customer.
- `POST /api/crm/leads/:id/initialize-project` creates a **preliminary** project for surveys, drawings, BOQ, and quotations. It must not set lead `contracted` or customer `actual`.
- Only `POST /api/crm/leads/:id/confirm-contract` writes `lead_conversion_events` and first conversion timestamps.
- CRM lists, merge, export, analytics, campaign details, and profiles apply `resolveCrmAccess` in SQL before pagination and aggregates. Empty scopes deny.
- Campaign budget/spend require `advertising.financials.read` to view and `advertising.financials.update` to write. Missing spend is omitted, never zero.
- Lookups in `crm_lookup_values` are configurable. Do not hardcode unconfirmed classifications.
- Lead conversion rate uses the same capture cohort for numerator and denominator. Period conversions are a separate KPI. Preliminary projects are excluded from commercial metrics.

## Schema changes

- Version-controlled SQL in `server/migrations/`
- Applied only by `npm run migrate --prefix server`
- Grants for `dyar_runtime` must not include `CREATE` on `public`
- Do not invent accounting posting policies or add business modules in foundation hardening work

## Tests

- Run the relevant automated tests for the files you change (`npm test --prefix server`, `npm run typecheck --prefix server`, `npm run lint`, `npm run build`)
- Runtime tests must use `DATABASE_RUNTIME_URL` only and must **not** run migrations
- Isolate fixtures with unique run ids. Delete only those ids. Never `DELETE … WHERE username LIKE` across other users, projects, notifications, or audit rows
- Do not swallow unexpected cleanup failures
- Assert HTTP status **and** persisted database results. A sent request is not a passing test
- Prove unauthorized project and warehouse access is rejected

## Do not

- Deploy to Hostinger unless an explicit production-cutover task says so
- Drop/truncate production data or delete unrelated business rows
- Print or commit secrets (`.env`, invite tokens, bootstrap passwords, backups)
- Grant `CREATE` on `public` to `dyar_runtime`
- Invent accounting posting policies
- Modify unrelated modules when the task is local
- Disable ESLint rules to obtain a passing result
- Access the retired Supabase project
