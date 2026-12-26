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

Additive `012`–`015` are **not** in production `REQUIRED_MIGRATIONS` (`000`–`010`). Isolated migrate may apply them; production must not.

### Production release checklist (read-only — do not execute)

| Version | File | Owner action |
| --- | --- | --- |
| 012 | `012_quotations_contracts.sql` | Apply only with explicit owner authorization after backup. Startup will not require it until `REQUIRED_MIGRATIONS` is raised. |
| 013 | `013_quotations_addenda.sql` | Depends on 012. Addendum kinds, source links, schedule/payment impact. |
| 014 | `014_crm_customer_classification.sql` | CRM classification lookup seed. Do not edit checksum after apply. |
| 015 | `015_crm_unit_types.sql` | Unit type lookup seed (villa/townhouse/apartment/duplex). |
| Runtime | `DATABASE_RUNTIME_URL` only | No migrate during API startup. `npm run migrate --prefix server` is administrative. |
| Verify | `dyar_schema_migrations` | Confirm 000–010 present in production before any 012+ apply. Confirm isolated local history separately. Do not run migrate. |

## Blockers / owner-only

- Do not merge this PR, deploy Hostinger, or apply `011`/`012`–`015` to production.
- Cloudflare R2 remains deferred. Use existing private filesystem storage.

## Later (not this branch)

`docs/NEXT_PHASE_BACKLOG.md` and remaining ERP modules. Accounting posting policies are not invented here.
