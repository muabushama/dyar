# Existing HR in DYAR (inspection)

Inventory of the prototype HR surface. Directory create (`POST /api/staff`) reuses `staff`, projects, and RBAC. Login identity remains `users` — do not duplicate it.

## Canonical identity (reuse)

| Entity | Table | Notes |
| --- | --- | --- |
| Login accounts | `public.users` | UUID, password, `login_enabled`, `is_root`. Mapped from `app_accounts`. |
| Departments | `public.departments` | Auth/org dimension (`own_department` / `selected_departments`). |
| Roles / permissions | `public.roles`, `public.permissions`, `public.user_roles` | Central RBAC. Do not invent a second HR role model. |
| Resource scopes | `public.user_access_scopes` | Project / warehouse / department. Empty scopes deny. |

`staff` is **not** a login identity. It is a prototype operational row (directory, attendance, payroll numbers, KPIs). Do not copy a previous HR schema on top of `users`.

## Prototype staff

`000_prototype_core.sql` defines `public.staff`:

- Identity: `code` (display), bilingual name/title, hardcoded `dept` check (`site|tech|qc|sales`).
- Attendance: `check_in`, `check_out`, `hours`, `att_status` (`present|late`).
- Payroll NUMERIC columns: `basic`, `site_allow`, `incentive`, `bonus`, `deduct`, `pay_status`.
- KPI scores: `kpi_att`, `kpi_qc`, `kpi_task`.
- No FK to `users` or `departments`.

`public.tasks` optionally references `staff_id`.

## Permissions (`server/src/auth/catalog.ts`)

| Code | Sensitive | Use |
| --- | --- | --- |
| `hr.read` | no | Load staff in `GET /api/state` |
| `hr.create` | no | `POST /api/staff` directory create |
| `hr.attendance` | no | `PATCH /api/staff/:id/attendance` |
| `hr.payroll.approve` | **yes** | `PATCH /api/staff/:id/payroll`, payroll field visibility, and salary inputs on create |

`GET /api/state` redacts `basic` / `siteAllow` / `incentive` / `bonus` / `deduct` to `null` unless `hr.payroll.approve`. Do not substitute zeros.

Reports (`components/screens/reports-screen.tsx`) compute staff net from the same redacted payload.

## APIs

- Lists: staff arrives through the capped `GET /api/state` dump (`erp.state.read` + `hr.read`). There is no paginated `/api/hr/*` module.
- `POST /api/staff` — create a directory row (generated `STF-` code). Requires `hr.create` and a project in scope. Salary fields require `hr.payroll.approve` or they are rejected; omitted amounts store 0 and are redacted on read.
- `PATCH /api/staff/:id/attendance` — sets present / 08:00. Requires `hr.attendance` and row project access.
- `PATCH /api/staff/:id/payroll` — sets `pay_status = paid`. Requires `hr.payroll.approve`.
- `POST /api/tasks` — assign; `tasks.assign`. Staff lookup by code.

Quotes lookups can list staff (`kind: 'staff'`) as request assignees. That is not an HR directory API.

## UI

`components/screens/hr-engineers.tsx` at `/hr` (`lib/nav/routes.ts`). Tabs: directory, attendance, payroll, tasks, KPIs. Payroll totals hide when amounts are null. Shared DYAR components, RTL/LTR, dark mode.

## Constraints for the next HR pass

- Additive migrations only after `015`. Do not change checksums of `000`–`015`.
- Link employees to `users` / `departments`; do not duplicate those tables.
- Keep salary behind `hr.payroll.approve` (or a new catalog code seeded by migration if a narrower read is required).
- New lists must be paginated module endpoints, not a larger `/api/state`.
- Preserve branding, RTL/LTR, dark mode, and alignment rules in `.cursor/rules/dyar-execution.mdc`.
