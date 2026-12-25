# Technical Office implementation report

Branch: `feature/technical-office`  
Worktree: `C:\Minee\Projects\dyar-technical-office`  
Base: `origin/main` (includes merged Phase 3.9 / PR #9).

## Implemented

- Six tabs with real Express APIs, forms, validation, and authorization.
- Workspaces over existing projects; CRM initialize-project reuse.
- Surveys, drawings (2D/3D), rooms/requirements, BOQ versioning and technical handoff.
- Independent cache families; production remote sync still off.
- Persistent file store config (not Supabase Storage).
- Additive migration 011 prepared, not applied to production, not required at API startup.
- Workspace / engineer / product / UoM selectors load authorized database records (no typed-in project ids).
- Mutations publish committed `projectId` (workspace uid) so scoped SSE can prove eligibility without a follow-up lookup.

## Not done / blocked

- Applying 011 to production or the Phase 3.9 shared database.
- Hostinger `DYAR_FILE_STORAGE_DIR` provisioning.
- Isolated-DB browser workflow and 5-minute idle GET measurement (NOT VERIFIED until an isolated database is authorized).
- Native CAD/3ds preview and AI estimation (out of scope).
- Cross-account live TO updates after a later main rebase if 3.9 changes continue (base already contains PR #9).
