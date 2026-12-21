# Permissions matrix (seed defaults)

Financial codes are **not** granted to `finance_mgr` or `ceo` by the seed except as listed in `DEFAULT_ROLE_PERMISSIONS` in [server/src/migrate.ts](../server/src/migrate.ts). An administrator can grant them later without a code change.

| Role code | Notes |
| --- | --- |
| system_root | All catalog codes |
| ceo | Operational + users.read; no accounting.post / finance.profits.read in seed |
| superadmin | users/roles/permissions/audit/backups |
| sales_mgr | customers/leads/advertising.read |
| tech_mgr | technical_office / drawings |
| qc_mgr | QC + field |
| pm | projects, inventory.read, procurement.read |
| site_eng | field + inventory.read |
| finance_mgr | procurement.read, reports.read, contracts.read — **no** profits/valuation until granted |

Use the in-app matrix (`admin` module) to view inherited vs direct vs deny vs effective (`GET /api/admin/users/:id/effective`).
