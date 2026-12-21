# Phase 3 CRM verification — 2026-12-22

Authorized project: `jhifebtucmakeugwophu`. Retired project was not contacted. No Hostinger deploy. No merge to `main`.

Branch: `feature/crm-phase3` from foundation `f71066d`.

## Pre-migration inspection

Runtime inspect (`server/scripts/inspect-crm-pre008.ts`) on 2026-12-22:

- Applied versions: `000`–`007` only. **`008` was free.**
- Public tables: 101.
- `customers`, `leads`, `units`, `ad_campaigns`, `projects`, history tables: **0 rows**.
- `customers.first_conversion_lead_id`: uuid, all null → type change to bigint FK was safe.
- `customer_status_history.lead_id`: uuid, unused → replaced with bigint FK.
- Constraints: `leads_status_check`, `user_access_scopes_scope_type_check`.

## Schema applied

`npm run migrate --prefix server` applied `008_crm_phase3` (skipped 000–007). Checksums unchanged for prior files.

## Implemented behaviour

- Canonical `customers` with extra phones, configurable lookups, duplicate detection (advisory locks), authorized merge (no silent merge).
- Preliminary project vs confirmed contract are separate. Invented area×28500 conversion values were removed from `POST /api/leads/:id/convert` (now initializes a preliminary project).
- Follow-ups: scheduled / completed / cancelled; overdue derived; history in `lead_follow_up_events`.
- Campaign budget/spend require `advertising.financials.read` / `.update`. Missing spend is omitted, never zero. Analytics cost-per-lead uses NUMERIC division under the same financial permission and campaign owner scope.
- CRM lists, profiles, merge, export, analytics, campaign details use `resolveCrmAccess` before pagination and aggregates.
- UI: Sales module CRM shell (AR/EN), compact tables, live KPIs, no fake dashboard offsets on that screen.

## KPI formulas

See `docs/ANALYTICS_SPECIFICATION.md` and `GET /api/crm/analytics` `formulas` object.

- Lead conversion rate = `convertedLeadsInCohort / totalLeadsInCohort` (same capture window).
- Period conversions counted separately from `lead_conversion_events.occurred_at`.
- Returning customers, repeat inquiries, repeat contracts, and customers with multiple **contracted** projects are distinct metrics. Preliminary projects are excluded.

## Automated tests (actual)

`npm test --prefix server` on 2026-12-22:

- auth-security: 7 passed
- phase2-runtime: 33 passed (authorized project `jhifebtucmakeugwophu`, pooler)
- phase3-crm: **19 passed**

Phase 3 cases: phone-normalize, customer-create, concurrent-duplicate-create, customer-extra-phone, unit-create, campaign-financial-write, campaign-financial-hidden, lead-create, multiple-leads-per-customer, preliminary-project-not-conversion, repeat-initialize-idempotent, confirm-contract-converts, duplicate-conversion-prevented, follow-up-overdue, analytics-formulas-present, record-level-denied, export-denied-without-scope, concurrent-merge-and-history-preserved, campaign-financial-update-denied.

`npm run typecheck --prefix server` passed.

Re-run before `main` merge on 2026-12-22: auth 7, phase2 33, phase3 19, ESLint 0 errors (8 pre-existing warnings in `reports-screen.tsx`), server `tsc`, Next.js production build.

## Browser AR/EN (actual)

`npx tsx scripts/phase3-browser-verify.ts` against `http://localhost:3001` with a synthetic root user (Edge/Chromium). **9 passed**, cleanup succeeded:

login-english, session-established, dashboard-english, customer-create-english, lead-create-english, preliminary-project-english, confirm-contract-english, analytics-english, workflow-arabic.

Arabic pass confirmed CRM heading `المبيعات وإدارة العملاء`, unique-customer and conversion-rate labels, customer form, inquiry form, and confirm-contract action.

Requires `playwright-core` (install `--no-save`) and `CORS_ORIGIN` including the Next.js origin (`http://localhost:3000,http://localhost:3001`).

## Unresolved

- Attribution window for campaigns remains an open question.
- Contractor inquiry vs customer leads remains separate; not invented.
- Simultaneous projects per unit remains TBD.
- Quotation/BOQ/accounting posting are integration contracts only.
