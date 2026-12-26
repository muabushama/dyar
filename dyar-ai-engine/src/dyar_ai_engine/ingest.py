"""Ingestion stubs. Real Drive download is hard-disabled in Phase 0A."""

from __future__ import annotations

from dyar_ai_engine.constants import DRIVE_DOWNLOAD_FORBIDDEN_MESSAGE


class DriveDownloadForbiddenError(RuntimeError):
    """Raised when any caller attempts to fetch the real Drive dataset."""


def download_drive_dataset(**_: object) -> None:
    raise DriveDownloadForbiddenError(DRIVE_DOWNLOAD_FORBIDDEN_MESSAGE)


def ingest_from_drive(**kwargs: object) -> None:
    download_drive_dataset(**kwargs)
