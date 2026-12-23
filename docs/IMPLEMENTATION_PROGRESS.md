# DYAR implementation progress — 2026-12-22 (main baseline)

## Authorized database

- Project reference: `jhifebtucmakeugwophu`
- Retired (must not be used): `scscsyshotnwjnunoswa`
- Migrator: `DATABASE_MIGRATION_URL` / `DATABASE_URL` as `postgres.{ref}`
- Runtime: `DATABASE_RUNTIME_URL` as `dyar_runtime.{ref}`
- Guard: strict 20-character project-ref equality in `server/src/project.ts`

## Current development baseline (`main`)

Integrated 2026-12-22 from:

- `feature/database-architecture-v02` (`f71066d`) — foundation, auth, RBAC, migrations `000`–`007`
- `feature/crm-phase3` (`e9355dc` and successor documentation commit) — Phase 3 CRM, migration `008`

Those feature branches are preserved on GitHub for reference.

## Completed

- Auth/RBAC, SQL migrations `000`–`008`, login UI, admin UI, session middleware, permission catalog, audit trail
- CRM: canonical customers, extra phones, configurable lookups, concurrency-safe duplicate detection, authorized merge
- Preliminary project initialization separate from contract conversion (`initialize-project` vs `confirm-contract`)
- Follow-ups: scheduled / completed / cancelled, overdue derived, history preserved
- Campaign budget/spend gated by `advertising.financials.read` / `.update`
- Record-level CRM access on lists, profiles, merge, export, analytics, and campaign details
- Cohort conversion rate plus distinct returning / repeat-inquiry / repeat-contract / multi-project metrics
- Session-only API (no client-visible API key)
- Least-privilege `dyar_runtime` (no schema CREATE), TLS verification, NUMERIC as decimal strings
- Paginated/scoped `/api/state` with financial field redaction
- Automated tests: auth-security, phase2-runtime, phase3-crm
- Browser AR/EN CRM workflow verification (see [PHASE3_CRM_VERIFICATION.md](PHASE3_CRM_VERIFICATION.md))

## Phase 3.5 owner corrections (in progress on `feature/premium-ux-workflow-performance`)

- CRM screens, relational project forms, campaign analytics, and identity-scoped GET cache were updated for the owner review.
- Migration `010_crm_owner_corrections` is prepared and not applied. See [PHASE3_5_OWNER_CORRECTIONS.md](PHASE3_5_OWNER_CORRECTIONS.md).

## Intentionally not done

- No Hostinger deploy
- No drop/truncate of existing business tables
- Accounting posting rules are not encoded
- UI/UX redesign, skeleton loaders, query/caching optimization, and permissions-matrix UX are deferred — [NEXT_PHASE_BACKLOG.md](NEXT_PHASE_BACKLOG.md)
