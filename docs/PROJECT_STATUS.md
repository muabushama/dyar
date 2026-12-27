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

**Phase 5 — Quotations & Contracts** on `feature/quotations-contracts` (Draft PR #12). Owner UI reconstruction 2026-12-25: Stitch HTML converted into quotes React screens (overview, lists, request/quote/contract/addendum details, pricing sheet). Paired screenshots: `docs/quotations-contracts/review/`. Payment stages remain **unverified** until accounting allocations exist.

Presentation must match Stitch project `9430699551433759440`. Comparison notes: `docs/quotations-contracts/review/COMPARISON.md`.

`REQUIRED_MIGRATIONS` (API boot gate in `server/src/readiness.ts`) is **`000`–`010`**. That list is not a dump of applied history.

Actual history: production already has **`011_technical_office`** (Phase 4). Local/isolated may also have `012`–`015`. Do not re-apply `011`.

### Safe release procedure for `012`–`015` (read-only — do not execute)

1. Backup production. Confirm `dyar_schema_migrations` contains `000`–`011` and does **not** yet contain `012`–`015`.
2. With explicit owner authorization, run administrative `npm run migrate --prefix server` only (never during API startup). Versions apply in order: `012_quotations_contracts` → `013_quotations_addenda` → `014_crm_customer_classification` → `015_crm_unit_types`.
3. Re-read `dyar_schema_migrations` checksums for 012–015. Do not edit checksums after apply.
4. Leave `REQUIRED_MIGRATIONS` at `000`–`010` until a later owner-authorized boot-gate change. Missing 012 still 503s the quotes module only.
5. Isolated history is separate; never point migrate at production to “match” local.

| Version | File | Notes |
| --- | --- | --- |
| 011 | `011_technical_office.sql` | Already deployed. Skip. |
| 012 | `012_quotations_contracts.sql` | Quotations/contracts schema. |
| 013 | `013_quotations_addenda.sql` | Depends on 012. |
| 014 | `014_crm_customer_classification.sql` | Lookup seed. |
| 015 | `015_crm_unit_types.sql` | Lookup seed. |
| Runtime | `DATABASE_RUNTIME_URL` only | No migrate on API start. |

## Blockers / owner-only

- Do not merge this PR, deploy Hostinger, or apply `012`–`015` to production.
- Cloudflare R2 remains deferred. Use existing private filesystem storage.

## Later (not this branch)

`docs/NEXT_PHASE_BACKLOG.md` and remaining ERP modules. Accounting posting policies are not invented here.
