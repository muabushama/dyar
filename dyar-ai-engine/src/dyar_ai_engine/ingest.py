"""Drive dataset ingestion. Requires env secrets; never writes to Drive."""

from __future__ import annotations

from dyar_ai_engine.config import Settings, load_settings
from dyar_ai_engine.drive.errors import (
    DriveCredentialsMissingError,
    DriveDownloadForbiddenError,
    DriveGdownForbiddenError,
)
from dyar_ai_engine.drive.sync import SyncResult, sync_dataset
from dyar_ai_engine.drive.types import DriveClient

__all__ = [
    "DriveCredentialsMissingError",
    "DriveDownloadForbiddenError",
    "DriveGdownForbiddenError",
    "download_drive_dataset",
    "ingest_from_drive",
]


def download_drive_dataset(
    *,
    settings: Settings | None = None,
    client: DriveClient | None = None,
    download: bool = True,
) -> SyncResult:
    resolved = settings if settings is not None else load_settings()
    return sync_dataset(resolved, client=client, download=download)


def ingest_from_drive(
    *,
    settings: Settings | None = None,
    client: DriveClient | None = None,
    download: bool = True,
    **_ignored: object,
) -> SyncResult:
    return download_drive_dataset(settings=settings, client=client, download=download)
