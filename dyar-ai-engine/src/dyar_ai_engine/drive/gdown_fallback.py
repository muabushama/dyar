"""Optional gdown fallback. Never used for the confidential documented folder."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.config import Settings
from dyar_ai_engine.constants import (
    DOCUMENTED_DRIVE_FOLDER_ID,
    GDOWN_CONFIDENTIAL_FORBIDDEN_MESSAGE,
)
from dyar_ai_engine.drive.errors import DriveCredentialsMissingError, DriveGdownForbiddenError
from dyar_ai_engine.drive.ids import assert_drive_id


def assert_gdown_authorized(settings: Settings, folder_id: str) -> str:
    folder_id = assert_drive_id(folder_id, label="folder id")
    if folder_id == DOCUMENTED_DRIVE_FOLDER_ID:
        raise DriveGdownForbiddenError(GDOWN_CONFIDENTIAL_FORBIDDEN_MESSAGE)
    if not settings.allow_gdown_public:
        raise DriveGdownForbiddenError(
            "gdown is disabled. Set DYAR_ALLOW_GDOWN_PUBLIC=1 and pass "
            "--gdown-public only for an explicitly authorized public/anonymized "
            "folder. Do not make the original confidential folder public."
        )
    if settings.gdown_public_folder_id and folder_id != settings.gdown_public_folder_id:
        raise DriveGdownForbiddenError(
            "gdown folder id does not match DYAR_GDOWN_PUBLIC_FOLDER_ID"
        )
    return folder_id


def gdown_public_folder(settings: Settings, folder_id: str, dest: Path) -> Path:
    folder_id = assert_gdown_authorized(settings, folder_id)
    if not settings.data_root or not settings.artifact_root:
        raise DriveCredentialsMissingError(
            "gdown still requires DYAR_DATA_ROOT and DYAR_ARTIFACT_ROOT"
        )
    try:
        import gdown  # type: ignore[import-untyped]
    except ImportError as exc:
        raise DriveGdownForbiddenError(
            "gdown is not installed. Install extra drive-gdown only after the "
            "owner authorizes a public/anonymized folder."
        ) from exc
    dest.mkdir(parents=True, exist_ok=True)
    gdown.download_folder(id=folder_id, output=str(dest), remaining_ok=False, quiet=True)
    return dest
