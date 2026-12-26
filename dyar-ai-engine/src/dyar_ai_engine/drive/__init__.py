"""Read-only Google Drive dataset ingestion (Phase 0B)."""

from dyar_ai_engine.drive.auth import credentials_status, load_service_account_info
from dyar_ai_engine.drive.discovery import discover_dataset
from dyar_ai_engine.drive.errors import (
    DriveChecksumMismatchError,
    DriveCredentialsMissingError,
    DriveDownloadForbiddenError,
    DriveError,
    DriveGdownForbiddenError,
    DriveIncompleteDownloadError,
    DrivePathTraversalError,
    DrivePermissionDeniedError,
    DriveValidationError,
)
from dyar_ai_engine.drive.sync import sync_dataset

__all__ = [
    "DriveChecksumMismatchError",
    "DriveCredentialsMissingError",
    "DriveDownloadForbiddenError",
    "DriveError",
    "DriveGdownForbiddenError",
    "DriveIncompleteDownloadError",
    "DrivePathTraversalError",
    "DrivePermissionDeniedError",
    "DriveValidationError",
    "credentials_status",
    "discover_dataset",
    "load_service_account_info",
    "sync_dataset",
]
