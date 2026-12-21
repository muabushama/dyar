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

Post-apply: 101 public tables, 9 roles, 87 permissions, warehouses `WH-OCT` / `WH-TAG`, 8 mapped users. Login remains disabled until password reset. Demo password is rejected unless `DYAR_ALLOW_DEMO_LOGIN=1`.

## Compatibility

- Prototype Express DML tables kept with bigint keys.
- New ERD tables are additive UUID tables.
- No Hostinger deploy and no push to `main`.
