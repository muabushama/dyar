"""Local path safety. Preserve Arabic/English names; never escape the data root."""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path, PurePosixPath

from dyar_ai_engine.drive.errors import DrivePathTraversalError

_UNSAFE_CHARS = re.compile(r"[\x00-\x1f\x7f]")
_WIN_SEPARATORS = re.compile(r"[\\/]")


def normalize_name(name: str) -> str:
    """NFC-normalize so Arabic and English names round-trip on disk."""
    return unicodedata.normalize("NFC", name)


def sanitize_segment(name: str) -> str:
    """Return a single path segment. Reject traversal and separators."""
    if name is None:
        raise DrivePathTraversalError("Drive item name is missing")
    normalized = normalize_name(name).strip()
    if not normalized:
        raise DrivePathTraversalError("Drive item name is empty after normalization")
    if _UNSAFE_CHARS.search(normalized):
        raise DrivePathTraversalError("Drive item name contains control characters")
    if _WIN_SEPARATORS.search(normalized):
        raise DrivePathTraversalError("Drive item name contains a path separator")
    if normalized in {".", ".."}:
        raise DrivePathTraversalError("Drive item name is a reserved path segment")
    if normalized.startswith(".."):
        raise DrivePathTraversalError("Drive item name must not start with ..")
    return normalized


def relative_posix(*segments: str) -> str:
    parts = [sanitize_segment(segment) for segment in segments]
    return str(PurePosixPath(*parts)) if parts else ""


def resolve_under_root(root: Path, relative: str) -> Path:
    """Join relative POSIX path under root. Raise if the result escapes root."""
    if not relative:
        raise DrivePathTraversalError("Relative path is empty")
    posix = PurePosixPath(relative)
    if posix.is_absolute() or posix.anchor:
        raise DrivePathTraversalError("Relative path must not be absolute")
    if any(part in {"", ".", ".."} for part in posix.parts):
        raise DrivePathTraversalError("Relative path contains a reserved segment")
    root_resolved = root.resolve()
    candidate = (root_resolved / Path(*posix.parts)).resolve()
    try:
        candidate.relative_to(root_resolved)
    except ValueError as exc:
        raise DrivePathTraversalError("Resolved path escapes the data root") from exc
    return candidate


def disambiguate_name(name: str, file_id: str, taken: set[str]) -> str:
    """Keep the original name unless another sibling already uses it."""
    base = sanitize_segment(name)
    if base not in taken:
        taken.add(base)
        return base
    stem, suffix = _split_stem(base)
    for width in (8, 12, 16, len(file_id)):
        token = file_id[:width] if width <= len(file_id) else file_id
        candidate = f"{stem}__{token}{suffix}"
        candidate = sanitize_segment(candidate)
        if candidate not in taken:
            taken.add(candidate)
            return candidate
    raise DrivePathTraversalError(f"Could not disambiguate Drive name for id {file_id}")


def _split_stem(name: str) -> tuple[str, str]:
    if "." in name and not name.startswith("."):
        stem, dot, suffix = name.rpartition(".")
        return stem, f"{dot}{suffix}"
    return name, ""
