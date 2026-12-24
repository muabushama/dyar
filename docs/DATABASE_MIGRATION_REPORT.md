# Database migration report — 2026-12-21

## Authorized target

- Project: `jhifebtucmakeugwophu`
- User: `postgres` via session pooler `aws-1-eu-west-1.pooler.supabase.com:5432`
- Retired: `scscsyshotnwjnunoswa` (not contacted)

## Original schema (retired prototype, inspected earlier)

- 15 `public` tables, bigint identity PKs, numeric money, timestamptz.
- Backup path: `backups/2026-12-21T20-42-05-118Z/` (gitignored).

## Migrations executed on `jhifebtucmakeugwophu`

| Version | Result |
| --- | --- |
| 000_prototype_core | Applied |
| 001_auth_foundation | Applied |
| 002_crm_inventory | Applied |
| 003_project_documents | Applied |
| 004_catalog_procurement | Applied |
| 005_inventory_contracts_execution | Applied |
| 006_finance | Applied |
| 007_runtime_hardening | Applied — `dyar_runtime` LOGIN role, CREATE revoked, reporting indexes |
| 008_crm_phase3 | Applied — CRM lookups, phones, conversion/follow-up events, preliminary vs contracted projects, `own_assigned` scope |
| 009_crm_phase35_gaps | Applied — `leads.archived_at` and `leads.archive` |
| 010_crm_owner_corrections | Prepared, not applied — customer campaign attribution, campaign description, follow-up time/channel/assignee |

`010_crm_owner_corrections` is additive and does not rewrite historical business rows. Apply only after owner approval with `npm run migrate --prefix server`. Startup now requires `000`–`010`.

## Compatibility

- Prototype Express DML tables kept with bigint keys.
- New ERD tables are additive UUID tables.
- No Hostinger deploy. Foundation and Phase 3 CRM are the `main` development baseline as of 2026-12-22.
