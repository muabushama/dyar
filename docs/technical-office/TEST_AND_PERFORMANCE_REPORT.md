# Test and performance report

## Automated (no production writes)

- `npm run test:cache` now also covers quantity precision, preview write-guard, and isolated migrate URL rejection.
- Database-writing integration tests stay off `test:cache`. They require `DYAR_ISOLATED_TEST_DATABASE=1` and loopback `dyar_isolated_test`.

## Isolated database

PostgreSQL was **not** present on the developer machine (`psql` missing). Owner install steps: `docs/technical-office/ISOLATED_POSTGRES.md`.

011 was reviewed against 000–010 and rewritten to extend `drawing_requests` instead of adding parallel tables. It is **not** applied to production. Fresh 000–011 vs upgrade-from-010 cannot be executed until local Postgres exists.

## Browser / idle GETs / Stitch

Status: **NOT VERIFIED** (no isolated DB, no 3001/4001 run this pass).

Stitch mapping remains TO-D01–D25 / TO-M01–M12 in `DESIGN_REFERENCES.md`. Live HTML was not re-downloaded this pass; UI is functional TechShell, not mock Stitch pages.

## Hostinger preview

Preview at `*.hostingersite.com` is **not** an isolated database. Technical Office mutations are refused when preview is detected and `DATABASE_RUNTIME_URL` is the authorized production project.

## Production build

Run `npm run build` on this branch before merge. Do not deploy.
