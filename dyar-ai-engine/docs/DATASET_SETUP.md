# Dataset setup (Phase 0B)

Secure, read-only ingestion of the private Google Drive dataset into paths **outside git**.

Documented folder id: `16FMoe27h_M9WoILMcknhP5uMkohBzmqc`.

## What this phase does

- Official Google Drive API v3 with a **read-only** service account
- OAuth scope `https://www.googleapis.com/auth/drive.readonly` only
- Recursive folder traversal with pagination
- Preserves nested structure and Arabic/English names
- PDF / TXT / XLSX plus explicit recording of every other MIME type
- Duplicate name and duplicate file-id detection
- Path-traversal rejection, MIME magic checks, size limits, SHA-256
- Compares Drive `md5Checksum` / `sha256Checksum` when the API provides them
- Bounded backoff on retryable HTTP errors (not on 403)
- Incomplete downloads fail loudly; nothing is silently skipped
- Versioned private manifests under `DYAR_ARTIFACT_ROOT`
- Resumable local retrieval (verified files are not re-downloaded)
- **Never writes to Drive** and never overwrites Drive originals

## What it does not do

- Train models
- Make the original folder public
- Use gdown against the confidential folder
- Bypass permission errors
- Commit datasets, manifests with file bytes, or service-account JSON
- Inspect final certificate **target values** (that is a later audit phase, after holdout lock)

## Owner setup (required before real access)

Real `discover` / `sync` stop **before** any Google call if secrets are missing.

1. Google Cloud Console → create or select a project.
2. Enable **Google Drive API** (`drive.googleapis.com`).
3. Create a **service account**. No GCP project IAM roles are required for Drive
   file access; access comes from sharing the Drive folder.
4. Create a JSON key. Store it only in `GOOGLE_SERVICE_ACCOUNT_JSON`
   (absolute path to the file, or the JSON object as the secret value).
   Never commit it. Never paste it into git, tickets, chat, or logs.
5. Copy the service account `client_email`.
6. In Google Drive, open folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc`.
7. Share that folder with the service account email as **Viewer**.
   - Do not grant Editor or Commenter.
   - Do not set “Anyone with the link” / public.
   - Do not use gdown on this folder.
8. Set environment (local `.env` that stays untracked, or agent secrets):

```bash
export GOOGLE_SERVICE_ACCOUNT_JSON=         # path or JSON
export DYAR_DRIVE_FOLDER_ID=16FMoe27h_M9WoILMcknhP5uMkohBzmqc
export DYAR_DATA_ROOT=/absolute/path/outside/git
export DYAR_ARTIFACT_ROOT=/absolute/path/outside/git
```

Optional:

```bash
export DYAR_MAX_FILE_BYTES=536870912        # 512 MiB default
export DYAR_DRIVE_PAGE_SIZE=100             # cap 1000
```

9. Run:

```bash
python -m dyar_ai_engine doctor
python -m dyar_ai_engine discover    # inventory + manifest, no download
python -m dyar_ai_engine sync --development-only --locked-id <anon id>   # first run on a machine
python -m dyar_ai_engine sync --development-only                         # later; reads the lock file
python -m dyar_ai_engine audit       # development projects only; stops without a lock
# without secrets:
python -m dyar_ai_engine audit --synthetic
```

The locked project is dropped from the Drive root listing by its anonymous id. Its contents are not listed, downloaded, hashed or opened; only its folder name is seen. An empty folder with that name is left in the tree, and `audit` stops with an error if the folder is missing. Every CLI download refuses to run while the locked id is unknown, and nothing chooses a holdout for real data.

Stdout prints **counts and manifest paths only**. File bytes and confidential names stay in the private manifest under `DYAR_ARTIFACT_ROOT/manifests/`.

## Local layout

```
$DYAR_DATA_ROOT/drive/<folder_id>/tree/…original structure…
$DYAR_ARTIFACT_ROOT/manifests/dataset-manifest-v1.0.0-<UTC>.json
$DYAR_ARTIFACT_ROOT/manifests/dataset-manifest-latest.json
```

Raw files are gitignored. Do not copy them into `dyar-ai-engine/`.

## gdown (optional, not for this folder)

`gdown` is an extra (`drive-gdown`) for a **separately authorized public/anonymized** folder.

- Requires `DYAR_ALLOW_GDOWN_PUBLIC=1` and `--gdown-public`
- Folder id must not be `16FMoe27h_M9WoILMcknhP5uMkohBzmqc`
- Do not make the original confidential folder public in order to use gdown

## Permission errors

HTTP 403 means the service account authenticated but cannot read the file or folder. Share the folder as Viewer. Do not bypass 403. Do not switch to gdown.

## Tests

Automated tests use a mocked in-memory Drive API and synthetic bytes. They never call Google and never require credentials.
