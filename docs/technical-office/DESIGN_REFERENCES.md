# Technical Office design references

Stitch project: `9430699551433759440` (DYAR Enterprise CRM Design System). HTML/screenshots retrieved via MCP `download_file` only; expiring Google URLs are not committed.

| Screen | Device | App route | Component |
| --- | --- | --- | --- |
| TO-D01 Technical Overview | Desktop | `/tech` | `TechShell` overview tab |
| TO-D02 Workspaces list | Desktop | `/tech/workspaces` | workspaces list |
| TO-D03/D04 Workspace populated/empty | Desktop | `/tech/workspaces/:id` | workspace detail |
| TO-D05/D06 Surveys calendar/list | Desktop | `/tech/surveys` (`?view=calendar`) | surveys |
| TO-D07 Survey details | Desktop | `/tech/surveys/:id` | survey detail |
| TO-D08/D09 Drawings + review | Desktop | `/tech/drawings`, `/tech/drawings/:id` | drawings |
| TO-D10/D11 Requirements | Desktop | `/tech/requirements`, `/tech/requirements/:id` | rooms |
| TO-D12–D15 BOQ list/editor/financial/review | Desktop | `/tech/boq`, `/tech/boq/:id` | BOQ; financial columns only with `finance.costs.read` or `finance.profits.read` |
| TO-D16–D22 Drawers | Desktop | same routes + drawers | schedule, complete, upload, revision, requirement, BOQ, line |
| TO-D23–D25 Dialogs/empty/loading | Desktop | shared UI | existing Dialog/EmptyState/Skeleton |
| TO-M01–M12 | Mobile 390 | same routes | responsive `TechShell` |
| Add/edit room desktop+mobile | — | requirements drawers | `upsertTechRoom` |
| Dark-mode canvases | — | existing theme | no second theme |
| AI quantity coming soon | — | not implemented | no fake AI controls |

Owner corrections applied even when a canvas disagrees: RTL drawers opposite the sidebar, one Light/Dark/System theme, no 50 MB invented cap, no financials from `technical_office.manage` or `contracts.read`, 2D vs 3D, no mixed-unit totals, no auto-contract.
