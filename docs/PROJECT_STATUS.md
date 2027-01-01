# DYAR project status

Checkpoint for agents. Details live in the linked docs — do not copy them here.

## Completed (on `main` unless noted)

| Phase | What | Canonical |
| --- | --- | --- |
| Foundation | Auth, RBAC, migrations `000`–`007` | `AGENTS.md`, `docs/AUTHORIZATION_ARCHITECTURE.md` |
| Phase 3 CRM | Customers, leads, scopes, `008` | `docs/CRM_INTEGRATION_CONTRACTS.md`, `docs/PHASE3_CRM_VERIFICATION.md` |
| Phase 3.5 / 3.9 | UX, cache, realtime restore, `009`–`010` | `docs/PHASE3_5_VERIFICATION.md`, `docs/NETWORK_AND_PERFORMANCE_POLICY.md` |
| Phase 4 Technical Office | Surveys, drawings, BOQ, `011` | merged PR #11 at `891ac8f` / `93253e9` |

`docs/IMPLEMENTATION_PROGRESS.md` is the older `main` snapshot (2026-12-22).

## Current

**Phase 6 Project Management essential core** on `feature/project-management` (PR #22, additive `018_project_management_core`, not in `REQUIRED_MIGRATIONS`). Handover requires `projects.approve` with no `projects.update` fallback. Payment stages stay `unavailable` / `unverified` / `recorded` — never paid.

Owner-authorized production cutover for **018 only** (do not execute until the owner says so):

1. Backup production Postgres.
2. Confirm `dyar_schema_migrations` has `000`–`017` and does **not** include `018`.
3. `npm run migrate --prefix server` with `DATABASE_MIGRATION_URL` as the production postgres pooler user. Never during API startup. Never copy isolated URLs into production.
4. Verify checksum for `018_project_management_core`. Runtime stays `DATABASE_RUNTIME_URL` as `dyar_runtime.{jhifebtucmakeugwophu}` with no `CREATE` on `public`.
5. **Manual merge of PR #22** only after owner authorization. Do not deploy Hostinger until that merge is authorized.

**Daily Core Values acknowledgement** is on `main` (PR #21, additive `017`). Do not migrate production or deploy without owner authorization.

**HR independent development** on `feature/hr` (from `origin/main` after PR #12). Local loopback Postgres only (`dyar_hr_dev` + `dyar_isolated_test`). Existing HR inspection: `docs/hr/EXISTING_HR.md`. Local cluster: `docs/hr/LOCAL_POSTGRES.md`. Do not implement the previous HR product until that reference is provided. Do not migrate or deploy production.

**Phase 5 — Quotations & Contracts** is on `main` (merged PR #12). Payment stages remain **unverified** until accounting allocations exist.

Presentation must match Stitch project `9430699551433759440`. Comparison notes: `docs/quotations-contracts/review/COMPARISON.md`.

`REQUIRED_MIGRATIONS` (API boot gate in `server/src/readiness.ts`) is **`000`–`010`**. That list is not a dump of applied history.

Actual history: production already has **`011_technical_office`** (Phase 4). Local/isolated may also have `012`–`015`. Do not re-apply `011`.

### Safe production cutover (read-only — do not execute)

Hostinger auto-deploys `main` (`npm run build` / `npm start`). Do not push `main` until the database is ready.

1. **Backup** production Postgres. Confirm Hostinger `DYAR_FILE_STORAGE_DIR` is a private directory outside `public_html` and outside each release (see `docs/technical-office/STORAGE.md`).
2. **Read** `dyar_schema_migrations`: must include `000`–`011`; must **not** include `012`–`015`. Do not re-apply `011`.
3. **Migrate (admin only, owner-authorized):** `npm run migrate --prefix server` with `DATABASE_MIGRATION_URL` / `DATABASE_URL` as the production postgres pooler user. Never during API startup. Order: `012_quotations_contracts` → `013_quotations_addenda` → `014_crm_customer_classification` → `015_crm_unit_types`. Isolated `dyar_isolated_test` is a different database; never copy that URL into production.
4. **Verify** checksums for 012–015 in `dyar_schema_migrations`. Runtime remains `DATABASE_RUNTIME_URL` as `dyar_runtime.{jhifebtucmakeugwophu}` with no `CREATE` on `public`.
5. **Hostinger env** (panel only; see `README.md`): `DATABASE_RUNTIME_URL`, `DATABASE_MIGRATION_URL`, `CORS_ORIGIN=https://<domain>`, leave `NEXT_PUBLIC_API_URL` unset, Node 20. Do not bake isolated test flags.
6. **Merge PR #12 to `main` only after owner authorization.** GitHub → Hostinger rebuilds automatically. Confirm `/health`, login, and `/quotes` (012 present so the module is not 503).
7. Leave `REQUIRED_MIGRATIONS` at `000`–`010` until a later owner-authorized boot-gate change.

| Version | File | Notes |
| --- | --- | --- |
| 011 | `011_technical_office.sql` | Already deployed. Skip. |
| 012 | `012_quotations_contracts.sql` | Quotations/contracts schema. |
| 013 | `013_quotations_addenda.sql` | Depends on 012. |
| 014 | `014_crm_customer_classification.sql` | Lookup seed. |
| 015 | `015_crm_unit_types.sql` | Lookup seed. |
| Runtime | `DATABASE_RUNTIME_URL` only | No migrate on API start. |

## Blockers / owner-only

- Do not merge this PR, deploy Hostinger, or apply `012`–`015` to production until the owner executes the cutover above.
- Cloudflare R2 remains deferred. Use existing private filesystem storage.
- Payment stages remain unverified until accounting allocations exist.

## Later (not this branch)

`docs/NEXT_PHASE_BACKLOG.md` and remaining ERP modules. Accounting posting policies are not invented here.
