"""Package constants. Phase 0B ingests Drive only with explicit credentials."""

__version__ = "0.9.4"
PHASE = "V1.1"
DEVICE_DEFAULT = "cpu"

# Documented Drive source of truth. Fetch only via the official read-only API.
DOCUMENTED_DRIVE_FOLDER_ID = "16FMoe27h_M9WoILMcknhP5uMkohBzmqc"

DRIVE_READONLY_SCOPE = "https://www.googleapis.com/auth/drive.readonly"

MANIFEST_SCHEMA_VERSION = "1.0.0"

DEFAULT_MAX_FILE_BYTES = 512 * 1024 * 1024
DEFAULT_DRIVE_PAGE_SIZE = 100
DRIVE_PAGE_SIZE_CAP = 1000
RETRY_ATTEMPTS = 5
RETRY_BASE_DELAY_SECONDS = 0.5
RETRY_MAX_DELAY_SECONDS = 8.0
DOWNLOAD_CHUNK_BYTES = 1024 * 1024

OWNER_SETUP_STEPS = """\
DYAR AI Engine Phase 0B requires a read-only Google Drive service account.
Real dataset access was not started because credentials or permissions are missing.

Owner setup (do not make the original folder public):

1. Google Cloud Console → create or select a project.
2. Enable the Google Drive API (drive.googleapis.com).
3. Create a service account. No GCP project IAM roles are required for Drive
   file access; Drive ACLs are granted by sharing the folder.
4. Create a JSON key for that service account. Store it only in the secret
   GOOGLE_SERVICE_ACCOUNT_JSON (absolute path to the JSON file, or the JSON
   object as the secret value). Never commit the key. Never paste it into git,
   tickets, chat, or logs.
5. Copy the service account client_email from the JSON (the email only).
6. In Google Drive, open folder id 16FMoe27h_M9WoILMcknhP5uMkohBzmqc.
7. Share that folder with the service account email as Viewer (read-only).
   Do not grant Editor or Commenter. Do not set the folder to
   "Anyone with the link" / public. Do not use gdown against this folder.
8. Set environment variables (values from secrets / local paths outside git):
   GOOGLE_SERVICE_ACCOUNT_JSON=<secret>
   DYAR_DRIVE_FOLDER_ID=16FMoe27h_M9WoILMcknhP5uMkohBzmqc
   DYAR_DATA_ROOT=/absolute/path/outside/git
   DYAR_ARTIFACT_ROOT=/absolute/path/outside/git
9. Re-run:
   python -m dyar_ai_engine doctor
   python -m dyar_ai_engine discover
   python -m dyar_ai_engine sync

The engine uses OAuth scope https://www.googleapis.com/auth/drive.readonly only.
It never writes to Drive and never overwrites Drive originals.
gdown is an optional fallback for a separately authorized public/anonymized
folder only, and is refused for this confidential folder id.
"""

DRIVE_PERMISSION_DENIED_MESSAGE = (
    "Google Drive returned 403 (permission denied). The service account can "
    "authenticate but cannot read the requested file or folder. Share the "
    "dataset folder with the service account email as Viewer. Do not make the "
    "original folder public. Do not bypass this error with gdown."
)

GDOWN_CONFIDENTIAL_FORBIDDEN_MESSAGE = (
    "gdown is not allowed for the confidential Drive folder "
    f"{DOCUMENTED_DRIVE_FOLDER_ID}. Use the official Google Drive API with a "
    "read-only service account. Do not make the original folder public."
)
