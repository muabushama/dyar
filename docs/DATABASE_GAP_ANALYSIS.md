# Database gap analysis (live vs ERD v0.2)

Inspected 2026-12-21 via pooler as `dyar_api`.

## Live prototype (keep)

`app_accounts`, `leads`, `lead_follow_ups`, `projects`, `drawing_requests`, `approvals`, `inspection_requests`, `staff`, `tasks`, `snags`, `daily_site_reports`, `material_requests`, `notifications`, `id_counters`, `monthly_chart`.

PKs are **bigint**, not UUID. **No FKs**. Bilingual name strings link projects to IRs/snags/tasks.

## Target new tables (additive)

Identity: `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `user_permissions`, `user_access_scopes`, `user_sessions`, `password_resets`, `audit_events`, `departments`.

CRM: `customers`, `ad_campaigns`, `units`, `contractors`, history/interaction tables, `legacy_lead_customer_map` (no silent merge).

Inventory: `stock_locations` with seed `WH-OCT`, `WH-TAG`.

Later files: products, RFQ/PO, stock movements, contracts, journals, AI, workflow.

## Name collisions

Do not recreate `leads`, `projects`, `staff`, `tasks`, `notifications`. Expand later only if `ALTER` is granted on postgres-owned tables. Today `dyar_api` cannot ALTER or CREATE in `public`.

## Mapping

`users.app_account_id → app_accounts.id`. Customer identity is **not** 1 lead = 1 customer; backfill will group by normalized phone and mark ambiguous rows.
