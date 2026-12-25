# Workflows and state transitions

Workspace = existing `projects` row (preliminary or actual), never a second project entity. CRM `POST /api/crm/leads/:id/initialize-project` remains the idempotent handoff; `POST /api/tech/workspaces/request` reuses it.

## Surveys

`proposed` / `pending_approval` → `scheduled` (approve) → `completed`  
or → `cancelled` (not from completed).

Reschedule of an approved appointment returns it to `pending_approval`. Completion is a separate permission from approval.

## Drawings

`draft` → `in_review` (new revision file) → `approved` or `revision_requested`. Revisions increment `revision_no` uniquely; files are never overwritten.

## BOQ

`draft` → `in_review` → `approved` → `handed_off`. Handoff does **not** confirm a contract or convert the customer. Quantity totals are grouped by UoM; mixed units are never summed.

## Storage

`DYAR_FILE_STORAGE_DIR` must be an absolute directory **outside** the application release path. Local and production values must differ. `DYAR_FILE_MAX_BYTES` is required before uploads (no implicit 50 MB business cap). Backup that directory with the database; orphan files are `files` rows whose `storage_key` is missing on disk (or disk objects with no `files` row). Cleanup is an authorized ops job, not automatic delete of customer documents.
