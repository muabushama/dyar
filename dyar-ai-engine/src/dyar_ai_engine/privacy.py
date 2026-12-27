"""Private-data exclusion policy enforced in code and tests."""

from __future__ import annotations

from pathlib import Path

EXCLUDED_DIR_NAMES = frozenset(
    {
        "data",
        "raw",
        "processed",
        "confidential",
        "artifacts",
        "models",
        "runs",
        "secrets",
        ".venv",
    }
)

EXCLUDED_SUFFIXES = frozenset(
    {
        ".env",
        ".pem",
        ".key",
        ".p12",
        ".pfx",
        ".joblib",
        ".cbm",
        ".pkl",
        ".pickle",
        ".pt",
        ".pth",
        ".onnx",
        ".sqlite",
        ".db",
        ".parquet",
    }
)

EXCLUDED_NAME_MARKERS = (
    "service-account",
    "credentials.json",
    "token.json",
    "google-service-account",
)

SYNTHETIC_ALLOWED_RELATIVE_PREFIX = "tests/fixtures/synthetic/"


def is_excluded_path(path: Path, *, package_root: Path | None = None) -> bool:
    """Return True if path must stay out of git / Cursor index."""
    parts = {part.lower() for part in path.parts}
    if parts & {name.lower() for name in EXCLUDED_DIR_NAMES}:
        if package_root is not None:
            try:
                relative = path.resolve().relative_to(package_root.resolve())
            except ValueError:
                return True
            as_posix = relative.as_posix()
            if as_posix.startswith(SYNTHETIC_ALLOWED_RELATIVE_PREFIX):
                return False
        else:
            return True
        return True
    name = path.name.lower()
    if name == ".env.example":
        return False
    if name.startswith(".env"):
        return True
    suffix = path.suffix.lower()
    if suffix in EXCLUDED_SUFFIXES and name != ".env.example":
        return True
    return any(marker in name for marker in EXCLUDED_NAME_MARKERS)


def iter_secret_like_values(mapping: dict[str, str]) -> list[str]:
    """Return keys whose values look filled in (placeholders must stay empty)."""
    filled: list[str] = []
    for key, value in mapping.items():
        if value.strip():
            filled.append(key)
    return filled
