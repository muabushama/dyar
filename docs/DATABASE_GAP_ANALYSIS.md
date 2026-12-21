# Database gap analysis (new DYAR vs ERD v0.2)

Inspected 2026-12-21 on authorized project `jhifebtucmakeugwophu` as `postgres`.

## Prototype (kept)

`app_accounts`, `leads`, `lead_follow_ups`, `projects`, `drawing_requests`, `approvals`, `inspection_requests`, `staff`, `tasks`, `snags`, `daily_site_reports`, `material_requests`, `notifications`, `id_counters`, `monthly_chart`.

PKs are **bigint**. `projects.uid` is an added UUID companion key.

## Auth / RBAC (applied)

`users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `user_permissions`, `user_access_scopes`, `user_sessions`, `password_resets`, `audit_events`, `departments`.

## Additive ERD domains (applied)

CRM, catalog, procurement, inventory, contracts, workflow, and finance tables from ERD v0.2. Chart of accounts is `gl_accounts`. Accounting posting rules are not encoded.

## Mapping

`users.app_account_id → app_accounts.id`. Customer identity is **not** 1 lead = 1 customer; backfill groups by normalized phone and marks ambiguous rows.
