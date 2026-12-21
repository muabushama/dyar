# Database schema (implemented vs planned)

## Implemented in SQL files on `jhifebtucmakeugwophu`

See `server/migrations/000_prototype_core.sql` through `007_runtime_hardening.sql`.

## Deviations from ERD v0.2

- Prototype operational PKs remain bigint so current Express DML is unchanged.
- `projects.uid` is a UUID companion key for future ERD links.
- New tables reference prototype bigint keys instead of replacing `leads`, `projects`, `staff`, `tasks`, `notifications`, `drawing_requests`, `material_requests`, `inspection_requests`, `snags`, or `daily_site_reports`.
- ERD chart-of-accounts table is named `gl_accounts`.
- Accounting posting rules are not encoded.
