# Test and performance report

## Automated (no production writes)

- `npm run test:cache` covers quantity precision, preview write-guard, isolated URL rejection, SSE kill-switch, and pool lifecycle.
- Database-writing integration tests stay off `test:cache`. They require `DYAR_ISOLATED_TEST_DATABASE=1` and loopback `dyar_isolated_test`.

## Isolated database

Local PostgreSQL 17 binaries live under `C:\Minee\Projects\dyar-local-postgres` (loopback `127.0.0.1:5432` only). Runtime database is `dyar_isolated_test` as `dyar_runtime`.

- Fresh install: `npm run migrate:isolated --prefix server` applied `000`–`011` to `dyar_isolated_test`.
- Upgrade from 010: empty `dyar_isolated_upgrade` received `000`–`010` then `011`. `drawing_requests.project_id` and `site_surveys.code` exist after 011 only. That database is not used by the API.

## API acceptance (isolated)

Synthetic CRM handoff → survey approve/complete → drawing + PNG revision → room requirement → BOQ submit/approve/clone/handoff succeeded. Unauthorized file GET returned 401. Two sessions (`admin` and `tech`) opened `/api/sync/events` with HTTP 200 while `DYAR_REMOTE_SYNC=sse`.

## Browser / idle / Stitch

- Browser login on `http://localhost:3000` against API `http://localhost:4000` reaches Technical Office with isolated data (workspaces 3, SRV-001–003, DRQ-2026-001–002, rooms on PRJ-02/03, BOQ-001–004).
- Six tabs loaded: Overview, Workspaces, Surveys, Drawings, Requirements, BOQ. English copy and Dark theme render without a language-driven blank. Mobile 390×844 keeps the six tabs and BOQ table.
- Stitch project `9430699551433759440` still lists TO-D01–D25 and TO-M01–M12. Implemented UI is functional `TechShell`, not a pixel clone. AI quantity canvas remains unimplemented on purpose.
- Five-minute idle `window.fetch` GET capture (after the page had already loaded): Overview 6.1 min → **0** GETs; BOQ 5.26 min → **0** GETs (no `/api/` PerformanceObserver entries either). SSE may stay open; it is not a REST GET poll.

## Hostinger preview

Preview at `*.hostingersite.com` is **not** an isolated database. Technical Office mutations are refused when preview is detected and `DATABASE_RUNTIME_URL` is the authorized production project.

## Production build

`npx next build` succeeded on this branch (retry after a concurrent-dev collision). Do not deploy. Do not apply 011 to production.
