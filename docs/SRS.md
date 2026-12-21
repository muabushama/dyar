# DYAR ERP — Software Requirements Specification & Data Model

**Product:** DYAR Construction & Finishing ERP  
**Repo:** https://github.com/muabushama/dyar  
**Audience:** programmers joining the codebase  
**Language:** bilingual UI (Arabic RTL / English LTR); this document is English with Arabic labels as they appear in the product.  
**Live site:** `https://dyar-eg.online`  
**Database:** dedicated Supabase Postgres project `dyar` (`jhifebtucmakeugwophu`). Never use the `icheck` database or the retired project `scscsyshotnwjnunoswa`.

This document is the source of truth for **what each screen does**, **what tables exist**, **how data relates**, and **every HTTP request cycle**. If UI and API disagree, trust the API + Postgres.

---

## 1. Purpose and scope

DYAR is an internal construction ERP for DYAR Egypt: sales pipeline, drawings, quality inspections, site operations, projects, HR, tasks, finance approvals, reports, and system accounts.

**In scope (implemented against Postgres):**

- SPA shell (single Next.js page, module switching)
- Full CRUD + workflow APIs for CRM, projects, QC IR, field (snags / daily reports / materials), HR, tasks, approvals, notifications
- Account CRUD with role + per-module permissions
- Backup export / import / wipe
- Hostinger single-process deploy (Next.js serves UI + `/api/*`)

**Out of scope / UI placeholders (no dedicated tables yet):**

- Client portal (`portal`) — display-only mock of progress/gallery
- Procurement (`procurement`) — display-only
- Warehouse (`warehouse`) — display-only
- Accounting (`accounting`) — display-only plus list of existing `approvals`
- Technical office “Verify BOQ” — toast only, does not persist MR status
- Contractor “settlement” — toast only
- Dashboard 12-month chart (`MONTHLY_CHART_12M`) — hardcoded, not from DB

---

## 2. System context

```
Browser (Next.js React SPA)
        |
        |  GET /  (static/SSR app)
        |  fetch /api/...  + header x-api-key
        v
Next.js (Hostinger: one Node process)
  app/page.tsx  +  app/api/[...path]/route.ts
        |
        |  in-process Express adapter (lib/dyar-backend.ts)
        v
Express (server/src)  — same code as local :4000
        |
        |  pg Pool  DATABASE_URL then DATABASE_URL_POOLER
        v
Supabase Postgres schema public  (database dyar)
```

**Local vs production**

| Environment | UI | API | Auth header |
| --- | --- | --- | --- |
| Local | `npm run dev` → `:3000` | `npm run dev:api` → `:4000` | `x-api-key` = `DYAR_API_SECRET` |
| Hostinger | `npm start` Next | Same process, `app/api/[...path]` | `x-api-key` baked as `NEXT_PUBLIC_API_SECRET` |

There is **no per-user session on the API**. The API key authenticates the app. User identity is a **client-side selected account** (`app_accounts`) used only to hide nav modules. Anyone with the API key can call any endpoint.

---

## 3. Stakeholders and roles

Roles live in `lib/dyar-data.ts` (`ROLES`) and `server/src/services/accounts.ts` (`ROLE_MODULES`).

| Role id | Arabic | English | Default modules |
| --- | --- | --- | --- |
| `ceo` | الرئيس التنفيذي | CEO | all |
| `superadmin` | الحساب الرئيسي | Main Account | all |
| `sales_mgr` | مدير المبيعات | Sales Manager | overview, sales, portal, tasks |
| `tech_mgr` | مدير المكتب الفني | Technical Office Mgr | overview, tech, tasks |
| `qc_mgr` | مدير مراقبة الجودة | QC Manager | overview, qc, field, contractors, tasks |
| `pm` | مدير مشروع | Project Manager | overview, tech, qc, field, projects, procurement, warehouse, contractors, hr, tasks |
| `site_eng` | مهندس موقع | Site Engineer | overview, qc, field, projects, warehouse, tasks |
| `finance_mgr` | المدير المالي | Finance Manager | overview, procurement, contractors, accounting, reports, tasks |

Nav visibility = intersection of `NAV_MODULES[].roles` **and** `app_accounts.modules` for the active account. Settings is CEO / superadmin only in the nav list.

Seeded usernames (password hashed in DB; demo seed uses a shared demo password on first seed): `ceo`, `admin`, `sales`, `tech`, `qc`, `pm`, `site`, `finance`.

---

## 4. Application shell

| File | Responsibility |
| --- | --- |
| `app/layout.tsx` | HTML shell, fonts, `DyarProvider` |
| `app/page.tsx` | Single page: login gate, sidebar, header, module switcher, footer |
| `components/layout/sidebar.tsx` | Module nav filtered by role + account.modules |
| `components/layout/header.tsx` | Title, language toggle, role switch, notifications |
| `components/layout/notifications-panel.tsx` | Unread list; mark one / mark all |
| `components/dyar-logo.tsx` | Company logo `/dyar-logo.jpg` |
| `components/dyar-footer.tsx` | PIXEL 01 + WhatsApp `https://wa.me/201034029665` |
| `lib/dyar-context.tsx` | Global state, all mutations, toast, language, account |
| `lib/dyar-api.ts` | `dyarFetch` / `dyarRequest` → JSON + `x-api-key` |
| `lib/dyar-backend.ts` | Hostinger: run Express inside Next route handlers |
| `app/api/[...path]/route.ts` | Catch-all `/api/*` |
| `app/health/route.ts` | Public `{ ok: true }` (no API key) |

**Client boot cycle**

1. `DyarProvider` mounts.
2. Restore `lang`, `role`, `activeAccountId` from `localStorage`.
3. `GET /api/state` → `DyarErpState`.
4. `GET /api/accounts` → account list; pick active (saved id if still active, else first ceo/superadmin).
5. Sidebar shows modules allowed for that account.
6. Every mutation: `POST/PATCH/PUT/DELETE /api/...` then replace `state` with the JSON body (full `DyarErpState` except accounts/backup endpoints).

---

## 5. Screens — what each page is responsible for

The UI is **not routed**. `activeModule: ModuleId` in context selects a component.

### 5.1 Overview — `components/screens/overview-screen.tsx`

KPI tiles from `state`: project count, lead count, IR pending, tasks open, contract totals. Lists recent projects, pending IRs, unread notifications. Chart uses hardcoded `MONTHLY_CHART_12M`. **Reads only.**

### 5.2 Sales & CRM — `components/screens/sales-screen.tsx`

Owns the commercial pipeline.

| UI action | API |
| --- | --- |
| List leads | from `state.leads` |
| Add lead | `POST /api/leads` |
| Edit lead | `PUT /api/leads/:id` (`id` = display code e.g. `LD-2026-01`) |
| Delete lead | `DELETE /api/leads/:id` (cascades follow-ups + drawing requests) |
| Add follow-up | `POST /api/leads/:id/follow-ups` |
| Request drawings | `POST /api/leads/:id/drawing-requests` `{ types: string[] }` |
| Convert to project | `POST /api/leads/:id/convert` — creates `projects` row, sets lead `status = contracted` |

Lead statuses: `new` \| `qualified` \| `proposal` \| `negotiation` \| `won` \| `lost` \| `contracted`.

### 5.3 Technical office — `components/screens/erp-modules.tsx` (`moduleId === 'tech'`)

Shows `drawingRequests` and `materialRequests`. “Verify BOQ” is **client toast only**. “Go to Sales” switches module.

### 5.4 Quality Control — `components/screens/qc-screen.tsx`

Inspection requests (IR).

| UI action | API |
| --- | --- |
| List IRs | `state.irs` |
| Create IR | `POST /api/irs` |
| Toggle checklist cell | `PATCH /api/irs/:code/checklist` `{ index, value: 'ok'\|'fail'\|'na' }` |
| Decide IR | `POST /api/irs/:code/decision` `{ decision, snagReason?, reinspectionDate? }` |
| Toggle signed scan | `POST /api/irs/:code/signed-scan` |

IR statuses: `pending` \| `approved` \| `rejected` \| `comments`.  
Approve / comments set `signed_scan = true`. Reject may store snag reason + reinspection date.

### 5.5 Mobile Site & QC Field — `components/screens/field-screen.tsx`

Site engineer operations.

| UI action | API |
| --- | --- |
| Add snag | `POST /api/snags` |
| Close snag | `POST /api/snags/:code/close` |
| Daily site report | `POST /api/daily-reports` |
| Material request | `POST /api/material-requests` |

Snag statuses: `open` \| `closed`.  
MR statuses: `pending` \| `issued` \| `closed` (create defaults to pending; no UI to change yet).

### 5.6 Projects & Sites — `components/screens/projects-screen.tsx`

| UI action | API |
| --- | --- |
| List / add / edit / delete | `POST PUT DELETE /api/projects` |
| Toggle status | `POST /api/projects/:id/toggle-status` (`onTrack` ↔ `delayed`) |

Project statuses: `onTrack` \| `delayed` \| `completed`.  
`profit` is stored; create/update from UI sends contract, cost, completion, deadline, names.

### 5.7 Client portal — `erp-modules.tsx` (`portal`)

Marketing-style client view. **No API writes.**

### 5.8 Procurement — `erp-modules.tsx` (`procurement`)

Placeholder purchasing UI. **No API writes.**

### 5.9 Warehouses — `erp-modules.tsx` (`warehouse`)

Placeholder stock UI. **No API writes.**

### 5.10 Contractors — `erp-modules.tsx` (`contractors`)

Lists IRs as stand-in for contractor settlements. Settlement button = toast.

### 5.11 Accounting — `erp-modules.tsx` (`accounting`)

Lists `approvals` as variation orders. Extra accounting widgets are static.

### 5.12 HR & Engineers — `components/screens/hr-screen.tsx`

| UI action | API |
| --- | --- |
| Staff CRUD | `POST PUT DELETE /api/staff` |
| Check-in present | `POST /api/staff/:code/attendance` (sets `att_status=present`, `check_in=08:00`) |
| Payroll pay | `POST /api/staff/:code/pay` (`pay_status=paid`) |

Staff `dept`: `eng` \| `fin` \| `sales` \| `admin`.  
`status`: `active` \| `leave` \| `inactive`.  
`attStatus`: `present` \| `absent` \| `leave`.  
`payStatus`: `pending` \| `paid`.

### 5.13 Reports — `components/screens/reports-screen.tsx`

Read-only analytics over **current `state` + `accounts`**. Tabs: timeline, projects, sales, tech, qc, field, hr, finance, tasks, accounts. Uses `createdAt` / `updatedAt` / domain dates. CSV export is client-side. **No extra API.**

### 5.14 Tasks & Calendar — `components/screens/tasks-screen.tsx`

| UI action | API |
| --- | --- |
| Create task | `POST /api/tasks` |
| Complete | `POST /api/tasks/:code/complete` |

Task statuses: `todo` \| `doing` \| `done`.  
`empCode` on the task is the **staff display code** (e.g. `EMP-01`), mapped via `staff.code` / `staff_id`.

### 5.15 Settings — `components/screens/settings-screen.tsx`

| UI action | API |
| --- | --- |
| List accounts | `GET /api/accounts` |
| Create / update / delete / toggle | `/api/accounts` |
| Export backup JSON | `GET /api/backup` |
| Import backup | `POST /api/backup/import` |
| Wipe operational data | `POST /api/backup/wipe` |

Wipe **does not** delete `app_accounts`. Import replaces listed operational tables then reseeds accounts if needed.

---

## 6. Domain workflows (business cycles)

### 6.1 Sales → drawings → project

```mermaid
flowchart LR
  A[Lead created] --> B[Follow-ups]
  B --> C[Drawing request]
  C --> D[Tech office sees DRW-*]
  B --> E[Convert to project]
  E --> F[Project PRJ-*]
  E --> G[Lead status contracted]
```

1. Sales creates a lead (`leads`).
2. Optional follow-ups (`lead_follow_ups.lead_id → leads.id`).
3. Optional drawing request (`drawing_requests.lead_id → leads.id`) with type list.
4. Initialize project: `POST /api/crm/leads/:id/initialize-project` creates a **preliminary** project (null financials) for surveys, drawings, BOQ, and quotations. The lead is not contracted and the customer is not marked actual.
5. Confirm contract: `POST /api/crm/leads/:id/confirm-contract` writes `lead_conversion_events`, sets lead `contracted`, and sets `first_converted_at` only on the first commercial conversion. Repeated confirms do not duplicate the event.

### 6.2 Site execution → QC IR

```mermaid
flowchart TD
  P[Project on site] --> IR[Create IR]
  IR --> CL[Checklist ok / fail / na]
  CL --> DEC{Decision}
  DEC -->|approved / comments| SIGN[signed_scan true]
  DEC -->|rejected| SNAG[snag_reason + reinspection_date]
  P --> DSR[Daily site report]
  P --> MR[Material request]
  P --> SG[Snag open / close]
```

**Important:** IRs, snags, daily reports, material requests, and tasks store **project names as text** (`ar_proj` / `en_proj`), not a foreign key to `projects.id`. Matching in reports is by string.

### 6.3 HR day

Staff row holds attendance + payroll + KPI in one table. Attendance toggle is a one-way “mark present”. Pay is a one-way “mark paid”.

### 6.4 Notifications

Created by API on some writes (new lead, follow-up, drawing, convert, IR, snag, DSR, MR, task, approval). Header panel: `POST /api/notifications/:code/read` and `POST /api/notifications/read-all`.

---

## 7. Entity-relationship diagram

Solid lines = real Postgres FKs. Dashed lines = logical / text references (no FK).

```mermaid
erDiagram
  ID_COUNTERS {
    text entity PK
    int last_value
  }

  APP_ACCOUNTS {
    uuid id PK
    text code UK
    text username UK
    text password_hash
    text ar_name
    text en_name
    text email
    text phone
    text role
    text[] modules
    text initials_ar
    text initials_en
    bool is_active
    timestamptz created_at
    timestamptz updated_at
  }

  PROJECTS {
    uuid id PK
    text code UK
    text ar_name
    text en_name
    text ar_client
    text en_client
    text ar_pm
    text en_pm
    numeric contract
    numeric cost
    numeric profit
    numeric completion
    text status
    date deadline
    timestamptz created_at
    timestamptz updated_at
  }

  LEADS {
    uuid id PK
    text code UK
    text ar_name
    text en_name
    text phone
    text ar_loc
    text en_loc
    numeric area
    text ar_finish
    text en_finish
    text ar_emp
    text en_emp
    text status
    text follow_up
    timestamptz created_at
    timestamptz updated_at
  }

  LEAD_FOLLOW_UPS {
    uuid id PK
    text code UK
    uuid lead_id FK
    date follow_date
    text ar_note
    text en_note
    text by_ar
    text by_en
    timestamptz created_at
  }

  DRAWING_REQUESTS {
    uuid id PK
    text code UK
    uuid lead_id FK
    text ar_client
    text en_client
    text ar_loc
    text en_loc
    text[] types
    date requested_at
    text status
    timestamptz created_at
    timestamptz updated_at
  }

  APPROVALS {
    uuid id PK
    text code UK
    text ar_title
    text en_title
    text ar_desc
    text en_desc
    numeric amount
    timestamptz created_at
  }

  INSPECTION_REQUESTS {
    uuid id PK
    text code UK
    text ar_proj
    text en_proj
    text ar_item
    text en_item
    text ar_eng
    text en_eng
    text status
    bool signed_scan
    text drawing_ref
    text snag_reason
    date reinspection_date
    jsonb checklist
    timestamptz created_at
    timestamptz updated_at
  }

  STAFF {
    uuid id PK
    text code UK
    text ar_name
    text en_name
    text ar_title
    text en_title
    text dept
    text ar_proj
    text en_proj
    text status
    text check_in
    text check_out
    numeric hours
    text att_status
    numeric basic
    numeric site_allow
    numeric incentive
    numeric bonus
    numeric deduct
    text pay_status
    numeric kpi_att
    numeric kpi_qc
    numeric kpi_task
    timestamptz created_at
    timestamptz updated_at
  }

  TASKS {
    uuid id PK
    text code UK
    text ar_title
    text en_title
    uuid staff_id FK
    text emp_code
    text ar_proj
    text en_proj
    date deadline
    text status
    timestamptz created_at
    timestamptz updated_at
  }

  SNAGS {
    uuid id PK
    text code UK
    text ar_title
    text en_title
    text ar_proj
    text en_proj
    text status
    date snag_date
    timestamptz created_at
    timestamptz updated_at
  }

  DAILY_SITE_REPORTS {
    uuid id PK
    text code UK
    text ar_proj
    text en_proj
    int workers
    text weather
    text activities
    date report_date
    timestamptz created_at
  }

  MATERIAL_REQUESTS {
    uuid id PK
    text code UK
    text ar_proj
    text en_proj
    text material
    numeric qty
    date request_date
    text status
    timestamptz created_at
    timestamptz updated_at
  }

  NOTIFICATIONS {
    uuid id PK
    text code UK
    text ar_text
    text en_text
    text time_ar
    text time_en
    text module
    bool is_read
    timestamptz created_at
  }

  LEADS ||--o{ LEAD_FOLLOW_UPS : "lead_id"
  LEADS ||--o{ DRAWING_REQUESTS : "lead_id"
  STAFF ||--o{ TASKS : "staff_id"
  LEADS ..> PROJECTS : "convert inserts project"
  PROJECTS ..> INSPECTION_REQUESTS : "ar_proj / en_proj text"
  PROJECTS ..> SNAGS : "project name text"
  PROJECTS ..> DAILY_SITE_REPORTS : "project name text"
  PROJECTS ..> MATERIAL_REQUESTS : "project name text"
  PROJECTS ..> TASKS : "project name text"
  STAFF ..> PROJECTS : "ar_proj / en_proj text"
  ID_COUNTERS ..> APP_ACCOUNTS : "next_display_code"
  ID_COUNTERS ..> PROJECTS : "next_display_code"
  ID_COUNTERS ..> LEADS : "next_display_code"
```

### 7.1 Identity and codes

Every business row has:

- Internal `id` UUID (Postgres).
- Public `code` text unique (what the UI and REST paths use): `PRJ-01`, `LD-2026-01`, `IR-104`, `EMP-01`, `TSK-01`, `SN-01`, `DSR-01`, `MR-01`, `DRW-01`, `FU-01`, `VO-104`, `NTF-01`, `ACC-01`.

`public.next_display_code(entity)` reads/updates `id_counters`.

API path params are **display codes**, not UUIDs — except lead nested routes resolve the lead by **code** then use UUID internally.

### 7.2 JSON field: IR checklist

`inspection_requests.checklist` is `jsonb` array of `'ok' | 'fail' | 'na'`. Default length comes from create payload.

---

## 8. Table dictionary (API JSON names)

Mappers: `server/src/mappers.ts`. Client types: `lib/dyar-types.ts`.

| Table | State key | UI code field | Notes |
| --- | --- | --- | --- |
| `projects` | `projects` | `id` ← `code` | |
| `leads` | `leads` | `id` ← `code` | `followUps[]` joined |
| `lead_follow_ups` | nested in lead | `id` ← `code` | ON DELETE CASCADE from lead |
| `drawing_requests` | `drawingRequests` | `id` ← `code` | CASCADE from lead |
| `approvals` | `approvals` | `id` ← `code` | |
| `inspection_requests` | `irs` | `id` ← `code` | |
| `staff` | `staff` | `id` ← `code` | |
| `tasks` | `tasks` | `id` ← `code` | `empCode` from staff |
| `snags` | `snags` | `id` ← `code` | |
| `daily_site_reports` | `dailyReports` | `id` ← `code` | |
| `material_requests` | `materialRequests` | `id` ← `code` | |
| `notifications` | `notifications` | `id` ← `code` | |
| `app_accounts` | not in `state` | `id` ← `code` | loaded separately |
| `id_counters` | — | — | sequence helper |

`GET /api/state` shape: `DyarErpState` (all operational collections). Accounts are **not** inside state.

---

## 9. Request cycles (HTTP)

### 9.1 Shared pipeline (production)

```mermaid
sequenceDiagram
  participant U as Browser
  participant N as Next.js page
  participant R as app/api/[...path]
  participant E as Express erpRouter
  participant S as services/*.ts
  participant P as Postgres

  U->>N: click / submit
  N->>R: fetch /api/... + x-api-key + JSON
  R->>E: handleExpress(req)
  alt missing/wrong key
    E-->>U: 401 UNAUTHORIZED
  else ok
    E->>S: handler
    S->>P: SQL (often transaction)
    P-->>S: rows
    S-->>E: DyarErpState or list
    E-->>U: 200 JSON
    N->>N: setState(body)
  end
```

Local: Next rewrites `/api/*` to `http://localhost:4000` except when `NEXT_PUBLIC_USE_INPROCESS_API=1`.

**204:** Hostinger adapter must not send a body on 204 (DELETE). Express may use 204; adapter maps empty body.

### 9.2 Load app

| Step | Method | Path | Body in | Body out |
| --- | --- | --- | --- | --- |
| 1 | GET | `/` | — | HTML SPA |
| 2 | GET | `/api/state` | — | `DyarErpState` |
| 3 | GET | `/api/accounts` | — | `AppAccount[]` (no password hash) |

### 9.3 Mutation pattern

Almost all writes return a **full new `DyarErpState`**. The client replaces the whole store. Do not send patches to React state yourself unless the endpoint returns a list (`/api/accounts`).

Exceptions:

- `GET/POST /api/backup*` — backup document or `{ ok, accounts }`
- `GET/POST/PUT/PATCH/DELETE /api/accounts*` — `AppAccount[]`
- `GET /health` and `GET /api/health` — `{ ok, service }` (`/health` has no API key on Express; Next also exposes `/health`)

### 9.4 API catalog

All `/api/*` except health require `x-api-key`.

| Method | Path | Service | Effect |
| --- | --- | --- | --- |
| GET | `/api/health` | — | liveness |
| GET | `/api/state` | `getState` | full ERP dump |
| POST | `/api/leads` | `createLead` | insert lead + notification |
| PUT | `/api/leads/:id` | `updateLead` | update by code |
| DELETE | `/api/leads/:id` | `deleteLead` | delete + cascade children |
| POST | `/api/leads/:id/follow-ups` | `addFollowUp` | insert FU |
| POST | `/api/leads/:id/drawing-requests` | `addDrawingRequest` | insert DRW |
| POST | `/api/leads/:id/convert` | `convertLead` | insert project, lead contracted |
| POST | `/api/projects` | `createProject` | insert |
| PUT | `/api/projects/:id` | `updateProject` | update |
| DELETE | `/api/projects/:id` | `deleteProject` | delete (does **not** cascade IRs/snags) |
| POST | `/api/projects/:id/toggle-status` | `toggleProjectStatus` | onTrack ↔ delayed |
| POST | `/api/irs` | `createIR` | insert IR |
| PATCH | `/api/irs/:code/checklist` | `updateIRChecklist` | jsonb index |
| POST | `/api/irs/:code/decision` | `decideIR` | status + signed/snag fields |
| POST | `/api/irs/:code/signed-scan` | `toggleIRSignedScan` | flip boolean |
| POST | `/api/staff` | `createStaff` | insert |
| PUT | `/api/staff/:code` | `updateStaff` | update |
| DELETE | `/api/staff/:code` | `deleteStaff` | may fail if tasks reference staff_id |
| POST | `/api/staff/:code/attendance` | `toggleAttendance` | present + 08:00 |
| POST | `/api/staff/:code/pay` | `markStaffPaid` | paid |
| POST | `/api/tasks` | `createTask` | insert + notify |
| POST | `/api/tasks/:code/complete` | `completeTask` | status done |
| POST | `/api/snags` | `createSnag` | insert |
| POST | `/api/snags/:code/close` | `closeSnag` | closed |
| POST | `/api/daily-reports` | `createDailyReport` | insert |
| POST | `/api/material-requests` | `createMaterialRequest` | insert pending |
| POST | `/api/approvals` | `createApproval` | insert VO |
| POST | `/api/notifications/:code/read` | `markNotificationRead` | is_read |
| POST | `/api/notifications/read-all` | `markAllNotificationsRead` | all read |
| GET | `/api/accounts` | `listAccounts` | accounts |
| POST | `/api/accounts` | `createAccount` | insert (password ≥ 6) |
| PUT | `/api/accounts/:code` | `updateAccount` | update including optional password |
| PATCH | `/api/accounts/:code/active` | `setAccountActive` | `{ isActive }` |
| DELETE | `/api/accounts/:code` | `deleteAccount` | delete |
| GET | `/api/backup` | `exportBackup` | JSON snapshot + counters |
| POST | `/api/backup/import` | `importBackup` | replace operational tables |
| POST | `/api/backup/wipe` | `wipeOperationalData` | truncate ops, keep accounts |

Request JSON field names are **camelCase** as in TypeScript types (`arName`, `enName`, …), not snake_case.

Zod validation: `server/src/validation.ts`.

Error JSON: `{ error: string, code: string }` with HTTP 400 / 401 / 404 / 500.

---

## 10. Backup document

Export includes all operational tables plus `id_counters` and account rows (without needing password hashes for display; import restores hashes if present in file). Wipe order respects FKs: follow-ups and drawings before leads; tasks before staff.

After wipe, `id_counters.last_value` reset for operational entities (accounts counter preserved).

---

## 11. Non-functional requirements

| Topic | Requirement |
| --- | --- |
| UI language | `ar` (RTL, Cairo) / `en` (LTR, Inter); `dir` on document |
| Numbers / money | `fmtNum` / `fmtCurrency` by locale |
| Time | ISO timestamps from Postgres `timestamptz`; reports show date + time |
| Auth API | shared secret; never commit `.env` |
| Database | only Supabase `dyar`; SSL via `DATABASE_SSL` |
| Hosting | Hostinger Node 20, one listen port, Next `npm start` |
| CORS | `DYAR_CORS_ORIGIN` list; allow header `x-api-key` |
| Payload | JSON up to 10mb (backup import) |
| Branding | DYAR logo; footer PIXEL 01 + WhatsApp 01034029665 |
| i18n of codes | display codes stay Latin (`PRJ-01`) |

---

## 12. Source map for programmers

| Concern | Path |
| --- | --- |
| Express entry | `server/src/index.ts`, `server/src/app.ts` |
| Routes | `server/src/routes/erp.ts` |
| Domain SQL | `server/src/services/erp.ts` |
| Accounts | `server/src/services/accounts.ts` |
| Backup | `server/src/services/backup.ts` |
| Pool | `server/src/db.ts` |
| Env | `server/src/config.ts` |
| Next API adapter | `lib/dyar-backend.ts`, `app/api/[...path]/route.ts` |
| Client types | `lib/dyar-types.ts` |
| Nav / roles | `lib/dyar-data.ts` |
| Hostinger notes | `README.md` |

---

## 13. Implementation gaps (do not assume they exist)

When extending the product, these are the usual next tables — they are **not** in Postgres today:

- Client users / portal sessions
- Procurement POs, suppliers, invoices
- Warehouse items, stock movements
- GL / journals / invoices (beyond `approvals`)
- Contractor contracts and settlement documents
- File/blob storage for drawings and signed IR scans (`signed_scan` is a boolean only)
- True user login (JWT/session) instead of API key + local account picker
- FK from site documents to `projects.id`

---

## 14. Definition of done for new features

1. Table + mapper + validation + route + service returning `getState()` or a typed list.
2. Screen under the correct `ModuleId` with AR/EN copy.
3. Role defaults in **both** `NAV_MODULES` and `ROLE_MODULES` if a new module id is added.
4. Backup table list in `server/src/services/backup.ts`.
5. `created_at` / `updated_at` if the entity appears in reports.
6. No writes to any database except `dyar`.
7. After the change, push `main` (GitHub auto-deploys Hostinger).
