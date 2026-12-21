# Phase 2.1 final verification — 2026-12-22

Authorized project: `jhifebtucmakeugwophu`. Retired project `scscsyshotnwjnunoswa` was not contacted. No Hostinger deploy. No merge to `main`. No business-data wipe.

Phase 2 (`d446185`) remains the development baseline. This phase did not rebuild schema, authentication, or RBAC architecture.

## Issues resolved

1. **Runtime vs migration split.** API startup (`index.ts`, `embedded.ts`, Next attach) uses only `DATABASE_RUNTIME_URL` via `assertRuntimeReady()`. Missing runtime credentials fail closed. Missing migrations `000`–`007` fail with an explicit migrate instruction. `npm run migrate --prefix server` and `npm run bootstrap --prefix server` are separate administrative commands. Migrate no longer maps legacy accounts or writes bootstrap passwords.
2. **Resource-level authorization.** Empty scopes deny project/warehouse/department access. `all_resources` is unrestricted. SQL filters run before `LIMIT`/`OFFSET` and before report aggregates. Writes resolve the named project server-side. Notifications, reports, backup export/import/wipe, and demo reset follow the same rules.
3. **Privilege escalation.** `createUser`, `updateUser`, `setUserRoles`, `setUserPermissionOverride`, `setUserScopes`, `initiateReset`, and `setRolePermissions` refuse undelegable roles/permissions, self-escalation, denial removal for undelegable codes, scope expansion beyond authority, and non-root changes to the protected root. Financial permissions stay configurable. Last-root lockout is unchanged.
4. **Test isolation.** `phase2-runtime.test.ts` no longer runs migrations, no longer deletes by name/text patterns, and no longer deletes audit rows. Fixtures use a unique run id. Cleanup uses exact ids. Unexpected cleanup failures are not swallowed. HTTP status and persisted rows are both asserted. Expired sessions use `hashToken` of a real token with `expires_at` in the past.
5. **Security.** Production cookies set `Secure`. CSRF rejects unknown Origin on cookie mutations; Bearer is exempt; production fails closed without Origin. Login and password-reset are rate limited. Session tokens are omitted from JSON in production unless `DYAR_RETURN_SESSION_TOKEN=1`. Bootstrap password is removed from `server/.env` after root login is enabled. `.gitignore` now also excludes `*.bak`, `*.backup`, `*.dump`, `*.sql.gz`.
6. **Pagination conventions.** `server/src/paging.ts` (`limit`/`offset`/`q`/`sort`/`dir`/`total`, cap 100) is the reusable list contract. `GET /api/projects` uses it. `GET /api/state` remains a temporary capped compatibility payload. Current UI is unchanged.
7. **Lint.** The four `react-hooks/set-state-in-effect` errors in login hydration, admin load, projects create-modal, and session bootstrap were fixed without disabling rules.
8. **AGENTS.md** documents module conventions for future work.

## Actual test counts and results

| Check | Result |
| --- | --- |
| `npx tsx scripts/auth-security.test.ts` | **7 passed** (resolver, demo password, redaction, money precision, project-ref strict, empty-scopes-deny, csrf-cookie-mutations) |
| `npx tsx scripts/phase2-runtime.test.ts` | **33 passed** (see list below) |
| `npm test --prefix server` | **40 passed** (7 + 33), exit 0 |
| `npm run typecheck --prefix server` | passed |
| `npx tsc --noEmit` (repo) | passed |
| `npm run build --prefix server` | passed |
| `npx next build` | passed |
| `npx eslint .` | **0 errors**. 8 pre-existing `react-hooks/exhaustive-deps` warnings in `components/screens/reports-screen.tsx` (unchanged, not in this phase’s screens) |

Phase 2.1 live tests (33):

- runtime-role-no-create
- migrations-000-007
- table-count-101
- roles-permissions-seed
- state-requires-session
- api-key-rejected
- demo-password-rejected
- root-login
- finance-login
- site-login
- project-a-persisted
- financial-decimal-precision
- csrf-cookie-origin-rejected
- unauthorized-financial-redaction
- payroll-forbidden
- authorized-project-read
- unauthorized-project-rejected
- unauthorized-warehouse-rejected
- unauthorized-project-write-rejected
- authorized-project-write
- custom-role
- user-create
- mid-session-deny
- configurable-financial-grant
- privilege-escalation-blocked
- undelegable-permission-blocked
- scope-expansion-blocked
- protected-root-reset-blocked
- self-escalation-blocked
- last-root-protected
- logout-revokes-session
- expired-session-rejected
- audit-log

Failed tests: none.

## Authorization coverage

| Case | Result |
| --- | --- |
| Unauthenticated `/api/state` | 401 |
| `x-api-key` | 401 |
| Empty / missing resource scope | deny (unit + live) |
| Site user GET own project | 200 and persisted code match |
| Site user GET other project by id | 403; row remains |
| Site user GET out-of-scope warehouse | 403 |
| Site user write daily report on other project | 403; no row inserted |
| Site user write daily report on assigned project | 201; row persisted |
| Finance user sees assigned project with contract/profit redacted | 200, fields `null` |
| Finance user payroll approve | 403 |
| Configurable `finance.costs.read` grant | persisted override + `/api/auth/me` |
| Delegate cannot grant `finance.costs.read` | 403; no override row |
| Delegate cannot assign `all_resources` | 403 |
| Delegate cannot reset protected root password | 403; no `password_resets` row |
| Delegate cannot assign `system_root` to self | 403 |
| Cookie mutation with foreign Origin | 403 |
| Reports summary aggregates only in-scope projects | SQL `WHERE` before `sum` |

## Runtime database privilege verification

Live `assertRuntimeReady()` against pooler:

- `current_user` starts with `dyar_runtime`
- `has_schema_privilege(..., 'public', 'CREATE')` is false
- Schema versions exactly `000`–`007`
- 101 public base tables

Application process never opens `DATABASE_URL` / postgres as a fallback.

## Test isolation verification

- Unique `p21_<time>_<hex>` usernames, role codes, and project names per run
- Cleanup deletes only fixture daily reports, notifications, and projects by exact codes
- Fixture users are deactivated (`login_enabled=false`) rather than deleted so append-only `audit_events.actor_user_id` stays valid
- Custom roles deleted by exact uuid
- No `DELETE` of `audit_events`
- No `LIKE 'p2_%'` / name-based project wipes
- Suite does not call `runMigrations()`
- Cleanup errors are logged and fail the run instead of `.catch(() => undefined)`

## Remaining risks or blockers

- `/api/state` is still a capped compatibility payload. New modules must use paginated endpoints.
- Mapped non-root accounts remain `login_enabled=false` until an administrator enables them.
- Deactivated synthetic users from verification runs remain because audit rows reference them. They cannot log in.
- Eight `exhaustive-deps` warnings on the reports screen are pre-existing and outside this phase.
- Accounting posting policy is still an open product question and was not invented here.
- Production must set `DATABASE_RUNTIME_URL`, `NODE_ENV=production`, and `CORS_ORIGIN`. Migration credentials must not be required at runtime.

None of these block starting business modules on this branch.

## Development readiness

**Ready** for business-module work on `feature/database-architecture-v02` against `jhifebtucmakeugwophu`.

Run:

```bash
npm run migrate --prefix server    # administrative, when schema changes
npm run bootstrap --prefix server  # administrative, account mapping / root activation
npm run dev:api
npm run dev
```

Login uses the bootstrapped root. After activation, `DYAR_BOOTSTRAP_ADMIN_PASSWORD` is removed from `server/.env`.
