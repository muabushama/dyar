"""Drive file/folder id validation. Prevents query injection into files.list."""

from __future__ import annotations

import re

from dyar_ai_engine.drive.errors import DriveValidationError

DRIVE_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,128}$")


def assert_drive_id(value: str, *, label: str = "id") -> str:
    if not value or not DRIVE_ID_PATTERN.fullmatch(value):
        raise DriveValidationError(f"Invalid Drive {label}")
    return value
