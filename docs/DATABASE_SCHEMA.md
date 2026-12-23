# Database schema (implemented vs planned)

## Implemented in SQL files on `jhifebtucmakeugwophu`

See `server/migrations/000_prototype_core.sql` through `010_crm_owner_corrections.sql`.

Phase 3 (`008_crm_phase3`) is additive: lookup values, extra phones, merge/conversion/follow-up history, lead/customer/project FKs, nullable project money, `commercial_status` (`preliminary` vs `contracted`), and `own_assigned` scopes. Inspected empty CRM tables before type changes (`first_conversion_lead_id` uuid → bigint).

Phase 3.5 (`009_crm_phase35_gaps`) adds `leads.archived_at` and the `leads.archive` permission.

Owner corrections (`010_crm_owner_corrections`) are additive: `customers.campaign_id`, `ad_campaigns.description`, and follow-up `follow_time` / `channel` / `assigned_user_id`. Historical rows are not backfilled. Engineering must take `011+`. Apply `010` only after owner approval.

## Deviations from ERD v0.2

- Prototype operational PKs remain bigint so current Express DML is unchanged.
- `projects.uid` is a UUID companion key for future ERD links.
- New tables reference prototype bigint keys instead of replacing `leads`, `projects`, `staff`, `tasks`, `notifications`, `drawing_requests`, `material_requests`, `inspection_requests`, `snags`, or `daily_site_reports`.
- ERD chart-of-accounts table is named `gl_accounts`.
- Accounting posting rules are not encoded.
