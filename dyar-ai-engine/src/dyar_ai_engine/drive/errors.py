"""Typed Drive ingestion errors. Messages must never include secrets or file bytes."""

from __future__ import annotations

from dyar_ai_engine.constants import (
    DRIVE_PERMISSION_DENIED_MESSAGE,
    GDOWN_CONFIDENTIAL_FORBIDDEN_MESSAGE,
    OWNER_SETUP_STEPS,
)


class DriveError(RuntimeError):
    """Base class for Drive ingestion failures."""


class DriveCredentialsMissingError(DriveError):
    """Env secrets or data roots are missing. No Google API call was made."""

    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(f"{reason}\n\n{OWNER_SETUP_STEPS}")


class DrivePermissionDeniedError(DriveError):
    """Drive 403. Do not bypass. Do not make the folder public."""

    def __init__(self, detail: str = "") -> None:
        suffix = f" ({detail})" if detail else ""
        super().__init__(DRIVE_PERMISSION_DENIED_MESSAGE + suffix)


class DrivePathTraversalError(DriveError):
    """A Drive name would escape the local data root."""


class DriveValidationError(DriveError):
    """MIME, size, name, or duplicate-id validation failed."""


class DriveIncompleteDownloadError(DriveError):
    """Local byte count does not match Drive size metadata."""


class DriveChecksumMismatchError(DriveError):
    """Local hash does not match a provider checksum."""


class DriveGdownForbiddenError(DriveError):
    """gdown was requested for the confidential folder or without authorization."""

    def __init__(self, message: str = GDOWN_CONFIDENTIAL_FORBIDDEN_MESSAGE) -> None:
        super().__init__(message)


class DriveDownloadForbiddenError(DriveError):
    """Kept for Phase 0A imports; raised when a write to Drive is attempted."""
