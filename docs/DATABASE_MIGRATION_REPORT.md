# Database migration report — 2026-12-21

## Original schema (live, inspected)

- 15 `public` tables, bigint identity PKs, numeric money, timestamptz.
- Zero foreign keys. Indexes on `lead_id` / `staff_id` only.
- RLS enabled with `deny_anon_authenticated` (`USING false`) for `anon` and `authenticated`.
- Grants: `dyar_api` DML only. Owner: `postgres`.
- Functions: `next_display_code`, `reset_dyar_demo`, `set_updated_at`.
- Prototype row counts at backup: app_accounts 9, leads 5, projects 5, staff 5, IRs 5, others smaller, monthly_chart 12.

## Backup

- Path: `backups/2026-12-21T20-42-05-118Z/` (gitignored).
- `MANIFEST.json` records schema SHA-256 `2618926b1dd0423ebea2ee18d14711ec838687335e7dfd18f363f6d1b82df467`.
- Live recheck of every table hash matched dumped files.
- Restore was **not** executed against the live database (forbidden).

## Migrations executed on live DYAR

| Version | Result |
| --- | --- |
| 001_auth_foundation | **Failed** — `permission denied for schema public` |
| 002_crm_inventory | **Not attempted** (001 failed; runner stops) |

Existing 15 tables and all prototype rows are unchanged.

## Files ready to apply after GRANT CREATE

- [server/migrations/001_auth_foundation.sql](../server/migrations/001_auth_foundation.sql)
- [server/migrations/002_crm_inventory.sql](../server/migrations/002_crm_inventory.sql)
- Runner: `npm run migrate --prefix server` (advisory lock, checksums, no silent skip on mismatch).

## Compatibility

- Hostinger production still runs old code against the same DB. No schema change has been applied, so the deployed app is unaffected.
- Dual-write and new auth are **not** active in production until this branch is deployed **and** DDL succeeds.
