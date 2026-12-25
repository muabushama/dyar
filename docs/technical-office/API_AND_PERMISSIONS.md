# Technical Office APIs and permissions

Base: `/api/tech/*`. Each resource is its own cache/sync family. `/api/tech` is **not** a family.

| Family | Endpoints |
| --- | --- |
| `/api/tech/overview` | `GET /overview` |
| `/api/tech/workspaces` | `GET /workspaces`, `GET /workspaces/:id`, `POST /workspaces/request` |
| `/api/tech/surveys` | CRUD-style schedule, patch, approve, complete, cancel |
| `/api/tech/drawings` | list/get/create/review/revisions on existing `drawing_requests` / `drawing_revisions` (no parallel drawings table) |
| `/api/tech/requirements` | rooms + requirements |
| `/api/tech/boq` | list/get/create/lines/submit/approve/handoff |

`POST /api/tech/drawings/:id/revisions` is raw binary (`x-dyar-filename`). `GET /api/tech/files/:id` streams authorized files.

## Permissions

| Code | Use |
| --- | --- |
| `technical_office.read` | lists and details |
| `technical_office.manage` | rooms/requirements (not financial, not survey/BOQ approval) |
| `surveys.schedule` / `surveys.approve` / `surveys.complete` | distinct survey actions |
| `drawings.upload` / `review` / `approve` | drawings |
| `boq.update` / `boq.approve` | BOQ edit vs technical approval/handoff |
| `files.read` | download/preview |
| `finance.costs.read` or `finance.profits.read` | **only** financial amounts |

`contracts.read` and `technical_office.manage` never reveal `contract`/`cost`/`profit` or prices. Product selectors omit prices.

Resource scopes: `resolveProjectAccess` in SQL before LIMIT and KPI counts. Empty scopes deny. Unauthorized UUID GET returns the same Forbidden/Not found policy as other modules.

## Schema

Additive `011_technical_office.sql` is **not** in `REQUIRED_MIGRATIONS` so production keeps booting until the owner authorizes `npm run migrate --prefix server`. Unmigrated environments receive HTTP 503 `NOT_CONFIGURED` from Technical Office APIs.
