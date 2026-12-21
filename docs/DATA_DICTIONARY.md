# Data dictionary (auth + CRM additions)

| Table | Purpose |
| --- | --- |
| users | Login identity; separate from staff payroll rows |
| roles | Custom roles, `system_root` protected |
| permissions | Stable codes from catalog.ts |
| user_roles | Many roles per user |
| role_permissions | Grants to a role |
| user_permissions | Per-user grant or deny |
| user_access_scopes | Project/warehouse/department restrictions |
| user_sessions | Hashed session tokens |
| password_resets | Hashed one-time tokens |
| audit_events | Append-only |
| customers | Canonical person/org; status potential/actual/not_converted |
| contractors | Separate from customer conversion |
| ad_campaigns | Attribution source |
| units | Multiple units per customer |
| stock_locations | Warehouses and sites; WH-OCT / WH-TAG seeded |
| gl_accounts | Chart of accounts (ERD name `accounts`) |
| dyar_schema_migrations | Applied migration versions and checksums |
| legacy_lead_customer_map | Repeatable lead→customer mapping with ambiguity flag |

Money columns (`projects.contract/cost/profit`, payroll amounts, approval amounts) are PostgreSQL `NUMERIC` serialized as decimal strings.
