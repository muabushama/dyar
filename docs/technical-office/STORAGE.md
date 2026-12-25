# Technical Office file storage

Customer drawings and survey attachments are stored on disk, not in git, not inside a Next.js/Hostinger release folder, and not in Supabase Storage.

## Configuration (keep local and production separate)

| Variable | Meaning |
| --- | --- |
| `DYAR_FILE_STORAGE_DIR` | Absolute directory **outside** the application release path. Required before any upload. The API refuses a path that resolves inside `process.cwd()`. |
| `DYAR_FILE_MAX_BYTES` | Required byte cap. There is **no** implicit 50 MB product limit. |

Examples (do not copy production into local `.env`):

- Local Windows: `C:/Minee/Projects/dyar-file-storage`
- Production Hostinger: a **private** directory outside `public_html` and outside each deployment release, for example `/home/<account>/dyar-files`. Do not put customer documents under `public_html`. Owner must set `DYAR_FILE_STORAGE_DIR` on the production host; this branch does not modify Hostinger.

Rebuilds and redeployments must not delete that directory.

## Authorization

Uploads (`POST /api/tech/drawings/:id/revisions`) require `drawings.upload` plus project scope.
Downloads and inline previews (`GET /api/tech/files/:id`) require `files.read` plus the same `resolveProjectAccess` SQL filter. Missing or out-of-scope files return not found / forbidden, never a raw disk path.

Executables, scripts, HTML, and SVG are rejected. MIME is sniffed from bytes.

## Backup and recovery

1. Back up `DYAR_FILE_STORAGE_DIR` on the same schedule as the Postgres dump.
2. Restore database first, then restore the directory to the configured absolute path.
3. `files.storage_key` is a relative key under that root (`YYYY-MM-DD/<uuid>/<name>`). Changing the root without moving files breaks downloads.

## Orphan cleanup (ops job, not automatic)

- **DB orphan:** `files` row whose `storage_key` is missing on disk.
- **Disk orphan:** file on disk with no `files.storage_key`.

Cleanup is an authorized operations procedure. Do not auto-delete customer documents from application code. Do not run cleanup against production without owner approval.
