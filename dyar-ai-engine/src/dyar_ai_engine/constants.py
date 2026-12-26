"""Package constants. Phase 0A does not download data or train models."""

__version__ = "0.0.1"
PHASE = "0A"
DEVICE_DEFAULT = "cpu"

# Documented Drive source of truth. Never used as a download target in this phase.
DOCUMENTED_DRIVE_FOLDER_ID = "16FMoe27h_M9WoILMcknhP5uMkohBzmqc"

DRIVE_DOWNLOAD_FORBIDDEN_MESSAGE = (
    "Phase 0A forbids downloading the real Drive dataset. "
    "Use synthetic fixtures only. The Drive folder id is documented as the "
    "source of truth and is not fetched by this CLI."
)
