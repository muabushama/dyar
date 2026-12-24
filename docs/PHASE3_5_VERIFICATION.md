# Phase 3.5 verification — 2026-12-23

Authorized project: `jhifebtucmakeugwophu`. Retired project `scscsyshotnwjnunoswa` was not contacted. No Hostinger deploy. No merge to `main`.

Branch: `feature/premium-ux-workflow-performance`  
Starting commit: `03479b9`  
PR: https://github.com/muabushama/dyar/pull/2

Local gitignored env files were present. Secret values were not printed. Runtime used `DATABASE_RUNTIME_URL` as `dyar_runtime`. Migrations used the migrator URL only through `npm run migrate --prefix server`.

## Git, environment, and backup

- Branch and tracking were already `feature/premium-ux-workflow-performance` at `03479b984d3e58ed07879ef0e8598a4bd96db28b`.
- `.env` contained `NEXT_PUBLIC_API_URL` (standalone UI → Express `:4000`).
- `server/.env` contained runtime, migration, and pooler URLs whose host/user referenced `jhifebtucmakeugwophu`. The retired project ref was absent.
- Recoverable backup: `backups/2026-12-23T18-47-25-445Z` (gitignored). Manifest: authorized project, Postgres 17.12, 106 tables, schema SHA-256 `a73543e7051898edcdb35fa96ab60391475bf635124e3eea1191db5a06253ee6`. 110 files, 1,045,474 bytes.
- `server/scripts/backup-database.mjs` previously hardcoded `d:/PIXEL01/DYAR/zip/...` and `rejectUnauthorized: false`. It now resolves paths from the script location, loads `server/certs/supabase-2021-ca.pem`, and uses TLS 1.2 with `rejectUnauthorized: true`.

## Migrations

Local files: `000`–`009`. Applied versions after this session:

| Version | Applied at (UTC) |
| --- | --- |
| `000_prototype_core` | 2026-12-21 21:26:13 |
| `001_auth_foundation` | 2026-12-21 21:26:14 |
| `002_crm_inventory` | 2026-12-21 21:26:15 |
| `003_project_documents` | 2026-12-21 21:26:15 |
| `004_catalog_procurement` | 2026-12-21 21:26:16 |
| `005_inventory_contracts_execution` | 2026-12-21 21:26:17 |
| `006_finance` | 2026-12-21 21:26:17 |
| `007_runtime_hardening` | 2026-12-21 21:39:56 |
| `008_crm_phase3` | 2026-12-21 22:54:00 |
| `009_crm_phase35_gaps` | 2026-12-23 18:50:29 |

`009_crm_phase35_gaps` is additive: `leads.archived_at`, index `leads_archived_idx`, permission `leads.archive`, grants to `system_root` / `ceo` / `sales_mgr`. It does not rewrite `000`–`008`. After apply, `leads.archived_at` exists and `leads.archive` is present. Runtime still has no `CREATE` on `public`.

Migration `009` was applied only after explicit approval.

## Automated checks (actual)

`npm test --prefix server` on 2026-12-23, authorized project, pooler:

- auth-security: 9 passed
- client-ip: 8 passed
- phase2-runtime: 33 passed
- phase3-crm: 19 passed
- phase35-crm-apis: 17 passed

Also passed:

- `npm run typecheck --prefix server`
- `npm run test:cache` (`query-cache tests passed`)
- `npm run lint` (0 errors)
- `npm run build` (`tsc` + Next.js 15.5.29 production build)

`package.json` `test:cache` now uses `npm exec --prefix server -- tsx` so Windows can run it.

Root `tsconfig.json` now excludes `server/`. Next.js production typecheck had been pulling `server/scripts/phase3-browser-verify.ts`, which optionally requires `playwright-core`.

## Live API — Express `:4000` and Next `/api` on `:3001`

Temporary isolated `p35live_` fixtures. 45 requests, 0 failures.

| Mode | Total measured ms |
| --- | --- |
| Express standalone | 18400.0 |
| Next attached API | 18952.5 |

Next `/health`: 17 ms. Express `/health`: 1.9 ms.

Selected Express timings (ms): lookups 532.9, assignees 525.2, customer-create 994.5, customers-list 656.2, unit-create 922.6, campaign-create 794.4, lead-create 1254.3, follow-up schedule 1314.9, reschedule 1124.9, initialize-project 1049.7, confirm-contract 1314.8, analytics 1704.3, `/api/state` 1078.8.

Selected Next attached timings (ms): lookups 541.3, assignees 532.0, customer-create 1403.7, lead-create 1242.1, confirm-contract 1308.3, analytics 1727.2, `/api/state` 1025.6.

These are live request durations against the authorized pooler, not synthetic lab numbers.

## Browser — standalone UI (`NEXT_PUBLIC_API_URL=http://localhost:4000`)

UI: `http://localhost:3001`. Synthetic root user used for the session, then deactivated.

Arabic workflows completed earlier in this verification:

- Customer `CUS-0045` Browser Verify p35b / `01093500001`
- Inquiry `LD-2026-025` → preliminary project (lead stayed new / project preliminary) → confirm contract (`متعاقد`, customer `actual`)
- Unit villa, address `p35b unit address`, area `180.5000`
- Follow-up scheduled then rescheduled to `2026-12-31`
- Campaign `CMP-018` spend `250.5000`
- Project `PRJ-33` Maadi — full finish, manager `متصفح٣٥`

CRM analytics after those workflows: unique customers 8, potential 5, actual 3, cohort leads 5, converted in cohort 3, period conversions 1, conversion 60%.

English CRM, projects, admin users/roles/matrix (`leads.archive` present)/scopes/audit, and remaining modules loaded without API-error screens. Placeholder modules still show explicit unavailable states (collections, receivables, monthly cash-flow series, client portal, purchasing, warehouses, accounting).

### Browser resource timings (standalone UI → `:4000`)

Cold reload of `/`:

- navigation 676 ms
- `/api/auth/me` 471 ms
- `/api/state` 668 ms
- 2 API requests

First CRM dashboard open:

- `/api/crm/lookups` 534 ms
- `/api/crm/users/assignees?limit=100` 535 ms
- `/api/crm/analytics` 1699 ms
- UI ready 1944 ms
- 3 requests

First Leads tab:

- `/api/crm/leads?limit=25&offset=0` 593 ms
- campaigns 609 ms
- units 609 ms
- table ready 648 ms

Revisit Leads within the 30 s GET cache: table ready 22 ms, no leads request. Dashboard revisit within TTL: 0 API requests.

CORS responses reported `transferSize` 0; durations above are Resource Timing `duration`.

## Browser — same-origin Next API

A temporary gitignored `.env.local` set `NEXT_PUBLIC_API_URL` empty so the UI called `/api` on `:3001`. The file was removed afterwards.

After a cache-disabled reload:

- `/api/auth/me` on `localhost:3001`: 8440 ms (first compile of the attached route)
- `/api/state` on `localhost:3001`: 1081 ms
- CRM dashboard requests all on `localhost:3001`: lookups 583 ms, assignees 601 ms, analytics 1800 ms, UI ready 2020 ms
- Loaded KPIs matched the standalone session (unique 8, conversion 60%)

## Defects found and fixed

1. Contract dialog showed a customer UUID and numeric project id. Lead list/detail now join `customer_code`, `preliminary_project_code`, and `converted_project_code`. The dialog shows `CUS-0016 — …`. The leads table shows `PRJ-33`.
2. Follow-up state rendered English `scheduled` in Arabic. States now use `مجدولة` / `مكتملة` / `ملغاة` / `متأخرة`.
3. Customer lifecycle rendered English `actual` / `potential`. Arabic now shows `فعلي` / `محتمل`, including the customer profile.
4. Mobile tables were clipped by parent `overflow-x-hidden`. Table/Page/Surface/CRM grids now use `min-w-0`. At 390×844 the leads table wrapper was 323 px with `overflow-x: auto` and 461 px content; horizontal scroll revealed Contract/Actions. Page `scrollWidth` stayed 390.
5. Session splash hydrated Arabic on the server and English on the client when `dyar_lang=en`. Language/role now use `useSyncExternalStore` with Arabic/`ceo` server snapshots. Splash text is bilingual. After reload, no hydration overlay.
6. Small primary buttons (`size="sm"`) lost `text-on-primary` because `tailwind-merge` treated `text-label-sm` as a text color. `cn()` now registers the custom font-size tokens. Contract / Complete / Sign in labels are white on `#121417`.
7. Backup script machine-specific paths and TLS settings, as above.

## Screenshots

Successful loaded screens (not API-error pages) are in `docs/phase3_5_screenshots/`.

Post-fix captures include:

- `phase35-login-ar-fixed.png`
- `phase35-overview-ar-clean.png`
- `phase35-crm-dashboard-ar-clean.png`
- `phase35-customers-ar-lifecycle.png`
- `phase35-customer-profile-ar.png`
- `phase35-leads-ar-buttons-fixed.png`
- `phase35-contract-dialog-ar-fixed.png`
- `phase35-followups-ar-clean.png`
- `phase35-campaigns-ar-clean.png`
- `phase35-analytics-ar-clean.png`
- `phase35-projects-ar-clean.png`
- `phase35-admin-users-ar-clean.png`
- `phase35-admin-roles-ar-clean.png`
- `phase35-admin-matrix-ar-clean.png`
- `phase35-overview-en-final.png`
- `phase35-crm-en.png`
- `phase35-leads-en-mobile-fixed.png`
- `phase35-leads-en-mobile-actions.png`
- `phase35-mobile-nav-en-clean.png`
- `phase35-crm-same-origin-en.png` (skeleton loaders)
- `phase35-crm-same-origin-loaded-en.png`

Earlier workflow captures (`phase35-prelim-dialog-ar.png`, `phase35-followup-dialog-ar.png`, `phase35-units-ar.png`, `phase35-leads-contracted-ar.png`) document the live CRUD path. Some of those frames still show the pre-fix black small-button labels.

## Remaining limitations

- `/api/state` remains a capped compatibility payload. Reports customer counts can lag the CRM unique-customer KPI.
- Collections, receivables, monthly expense series, and contract-by-sector still have no API in this phase.
- Client portal, purchasing, warehouses, and accounting remain explicit unavailable/placeholder screens.
- `PRJ-20` stores contract `5000000.00`, cost `3500000.00`, and profit `1000000000.00`. The dashboard displays that stored profit. Business rows were not rewritten.
- Some older contracted leads (`LD-2026-007`, `LD-2026-005`) have no converted project code.
- Campaign attribution window and contractor-vs-customer inquiry classification remain open questions from Phase 3.
- Next.js 15.5.29 reports itself as outdated in the dev overlay. It was not upgraded in this task.
- Isolated verification rows (`p35b`, `p35live_`, earlier `p3_` fixtures) remain in the shared database. Unrelated business rows were not deleted.
- The synthetic browser user was deactivated after testing.

## Out of scope confirmation

- Did not recreate the database.
- Did not access `scscsyshotnwjnunoswa`.
- Did not merge to `main`.
- Did not deploy to Hostinger.
- Did not commit `.env`, backups, or credentials.
