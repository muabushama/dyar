# Phase 3.5 — Premium UX, workflows, and performance

Branch: `feature/premium-ux-workflow-performance`  
Baseline: latest compatible `main` (`ada876b` at kickoff).  
Authorized database: `jhifebtucmakeugwophu` only.  
Not in this phase: Hostinger deploy, merge to `main` without approval, Phase 4 modules, schema recreation.

This is a **coherent ERP** pass, not a cosmetic reskin. Screens, forms, workflows, API gaps, and data fetching must feel like one product. Milestone 1 lands the foundation only.

## Intent

DYAR already authenticates, authorizes, and stores CRM/project/QC/HR/field data. The UI is still a prototype shell: raw inputs, disconnected actions, `/api/state` dumps, and a same-origin login bug. Phase 3.5 makes the existing modules usable as a bilingual Arabic/English ERP:

1. Shared design system and validated forms (RTL/LTR).
2. Workflow wiring on current APIs (inquiry → survey/drawings → preliminary project → contract).
3. Backend gaps that block those workflows (no invented Phase 4 posting).
4. Performance: stop full-state refresh, page and cache what screens actually show.
5. Login client IP on the Next-attached Express adapter.

## Milestone map

| Milestone | Owner | Status |
| --- | --- | --- |
| 1. Branch, plan, login IP, design-system primitives | this PR | in progress |
| 2. CRM API gaps (lead PATCH and related) | this PR | in progress |
| 3. CRM / project screens on the design system | later worker | queued |
| 4. HR / QC / field screens + workflow UX | later worker | queued |
| 5. Performance (fetch, cache, drop dump growth) | this PR | in progress |
| 6. Admin permissions-matrix UX + remaining polish | later worker | queued |

Do not rebuild CRM/project/HR/QC/field screens in milestone 1. Do not add lead PATCH here.

## Screen and form inventory (high level)

The app is a single Next.js page (`app/page.tsx`) switching `activeModule`. HTML `dir` follows `lang` (`ar` RTL, `en` LTR).

| Surface | File | Forms / primary interactions |
| --- | --- | --- |
| Login | `components/screens/login-screen.tsx` | username, password |
| Shell | `components/dyar-shell.tsx` | search, quick create, notifications, language |
| Overview | `components/screens/executive-dashboard.tsx` | KPI tiles, recent lists (mostly read) |
| Sales & CRM | `components/screens/crm-shell.tsx`, `sales-crm.tsx` | customer create, inquiry create, follow-up, campaign, lookups, merge, stage, prelim project, confirm contract |
| Technical office | `components/screens/erp-modules.tsx` (`tech`) | drawing / MR lists; BOQ verify is still toast-only |
| Quality control | `components/screens/quality-control.tsx` | IR create, checklist, decision, signed scan |
| Field | `components/screens/mobile-field.tsx` | IR, daily report, snag, material request |
| Projects | `components/screens/projects-screen.tsx` | create/edit project, status toggle |
| Portal / procurement / warehouse / contractors / accounting | `erp-modules.tsx` | placeholders; no Phase 4 posting |
| HR | `components/screens/hr-engineers.tsx` | staff CRUD, attendance, payroll, tasks |
| Reports | `components/screens/reports-screen.tsx` | date filters, client CSV |
| Settings | `components/screens/settings-screen.tsx` | accounts, backup import/export |
| Admin | `components/screens/admin-screen.tsx` | users, roles, permission matrix, scopes |
| Tasks | `erp-modules.tsx` / HR | assign / complete |

Reusable primitives in `components/ui/` replace the copy-pasted `input`/`select`/`table` markup on later milestones. Login is the first consumer.

## Milestone 1 — foundation (this PR)

### Login client IP

Same-origin `npm run dev` serves `/api/*` through `lib/dyar-backend.ts`. That adapter builds a synthetic `IncomingMessage` with **no socket**. Express `req.ip` (via `proxy-addr`) then throws. If the throw were swallowed, every login would share `unknown:<username>` for rate limit and session audit.

Fix:

- Capture the Node HTTP peer with `AsyncLocalStorage` on `http.Server.prototype.emit` (`instrumentation.ts` + first adapter import). Stored on `globalThis` so Next bundles cannot duplicate the store.
- Attach a socket stub with that `remoteAddress` on the synthetic request so `req.ip` is safe.
- Auth uses `clientIp(req)`, which never throws.
- **Do not trust client `X-Forwarded-For` by default.** `DYAR_TRUST_PROXY` (unset/`false` = off; `true`/`1` = one hop) is the only way Express will honor forwarded addresses. Local `next dev` stays on the TCP peer (`127.0.0.1` / `::1`).
- Tests drive the adapter-shaped request (no TCP `listen`). Existing API tests still listen on TCP and cannot see this bug.

No migration. Session `ip` column already exists.

### Design system

Source of truth: CSS tokens in `app/globals.css` (color, type, space, radius, shadow, z-index, motion). Components in `components/ui/` use logical properties (`ps`/`pe`, `start`/`end`, `text-start`) so Arabic RTL and English LTR share one implementation.

Primitives: `Button`, `TextField`, `SelectField`, `TextAreaField`, `Dialog`, `DataTable`, `Toast`, layout (`Page`, `Stack`, `Cluster`, `Surface`, `Section`), feedback (`EmptyState`, `ErrorState`, `Skeleton`), `DyarForm` + Zod field errors.

Later CRM/project work must import these instead of new one-off controls.

## Later milestones (do not implement here)

### Workflow wiring

Keep Phase 3 contracts: `initialize-project` is preliminary; only `confirm-contract` writes conversion. Wire UI so survey, drawings, BOQ/quotation, and contract sit on that project timeline. Empty/error/skeleton states on every list.

### Backend gaps

Likely: lead PATCH (edit without stage-only), tighter CRM form validation, any missing list filters the redesigned screens need. Still no accounting posting, inventory valuation, or new business modules.

### Performance

Paginated module endpoints already exist. New screens must not grow `GET /api/state`. Add request dedupe, stop N+1, cache lookups, reduce polling.

Milestone 5 (this PR): `GET /api/state` runs only while a dump-backed module is active and does not block CRM/admin/projects/settings. Client GET cache (TTL + in-flight dedupe) sits in `lib/query-cache.ts`. Language toggles do not refetch the dump. HTTP APIs send `Cache-Control: private, no-store`; hashed `/_next/static` assets are immutable.

### Tests

Each later PR: HTTP status **and** DB assertions; unauthorized project/warehouse denied; RTL smoke where UI changes. Runtime tests use `DATABASE_RUNTIME_URL` only and must not migrate.

## Constraints (every worker)

- Preserve concurrent work. Rebase/merge `main` if it moves; do not recreate this branch; do not force-push.
- `jhifebtucmakeugwophu` only. Never print or commit `.env` / secrets.
- Centralized session auth. CSRF on cookie mutations. Empty resource scopes deny.
- NUMERIC money stays strings. Parameterized SQL. Append-only `audit_events`.
- Do not deploy to Hostinger. Do not merge this branch to `main` from a worker.

## Files this milestone owns (avoid overlapping edits)

- `lib/dyar-backend.ts`
- `instrumentation.ts`
- `server/src/http/client-ip.ts`
- `server/src/http/client-ip-bind.ts`
- `server/src/routes/auth.ts` (client IP only)
- `server/src/app.ts` / `server/src/config.ts` (trust proxy)
- `server/scripts/client-ip.test.ts`
- `components/ui/**`
- `app/globals.css` (tokens)
- `components/screens/login-screen.tsx` (first consumer)
- `components/dyar-shell.tsx` (toast primitive only)
- `docs/PHASE3_5_IMPLEMENTATION_PLAN.md`

CRM/project/HR/QC/field screen files stay for later workers. They should **consume** `components/ui`, not fork it.

## Milestone 2 — API-gap status

Landed on this branch (no UI rebuild). CRM screens should call:

| Action | Call |
| --- | --- |
| Edit lead (not stage) | `PATCH /api/crm/leads/:id` |
| Archive lead | `POST /api/crm/leads/:id/archive` |
| Update unit | `PATCH /api/crm/units/:id` |
| Archive unit | `POST /api/crm/units/:id/archive` |
| Archive campaign | `POST /api/crm/campaigns/:id/archive` |
| Reschedule follow-up | `POST /api/crm/follow-ups/:id/reschedule` `{ date, note? }` |
| Assignee / manager picker | `GET /api/crm/users/assignees` (`leads.update`, names only) |
| Preliminary project | `POST /api/crm/leads/:id/initialize-project` `{ managerUserId }` |
| Confirm contract | `POST /api/crm/leads/:id/confirm-contract` |
| Direct project create | `POST /api/projects` → **preliminary**, profit ignored/null |

`GET /api/state` leads (and nested follow-ups) are CRM-scoped; empty CRM scope returns no leads. Do not grow state. Prefer paginated `/api/crm/leads`.

Leftover `/api/leads` (except drawing-requests) is deprecated in favor of `/api/crm/leads`. `PUT`/`DELETE /api/leads/:id` → 410.

Migration `009_crm_phase35_gaps` (`leads.archived_at`, `leads.archive`). Apply with `npm run migrate --prefix server`. Not applied from this environment (no runtime credentials present).
