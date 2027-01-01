"""Private run folders. Directories are 0700, files 0600, and run ids are unguessable."""

from __future__ import annotations

import fcntl
import os
import re
import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from dyar_ai_engine.estimator.types import EstimatorError

RUNS_DIRECTORY = "estimates"
_RUN_ID = re.compile(r"^est-\d{8}T\d{6}Z-[0-9a-f]{12}$")


def now_utc() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def private_directory(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    path.chmod(0o700)
    return path


def write_private(path: Path, data: bytes) -> None:
    """Atomic replace, never world-readable even for a moment."""
    partial = path.with_name(f".{path.name}.{secrets.token_hex(4)}.partial")
    descriptor = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "wb") as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())
    partial.replace(path)


def create_run(artifact_root: Path) -> tuple[str, Path]:
    base = private_directory(artifact_root / RUNS_DIRECTORY)
    run_id = f"est-{datetime.now(UTC):%Y%m%dT%H%M%SZ}-{secrets.token_hex(6)}"
    directory = base / run_id
    directory.mkdir(mode=0o700)
    return run_id, directory


def run_directory(artifact_root: Path, run_id: str) -> Path:
    if not _RUN_ID.fullmatch(run_id):
        raise EstimatorError("رقم التقدير غير صحيح.")
    directory = artifact_root / RUNS_DIRECTORY / run_id
    if directory.is_symlink() or not directory.is_dir():
        raise EstimatorError("هذا التقدير غير موجود على هذا الجهاز.")
    return directory


def list_runs(artifact_root: Path) -> list[str]:
    """Newest first. Runs that never finished have no estimate.json and are skipped."""
    base = artifact_root / RUNS_DIRECTORY
    if not base.is_dir():
        return []
    return sorted(
        (
            path.name
            for path in base.iterdir()
            if _RUN_ID.fullmatch(path.name) and (path / "estimate.json").is_file()
        ),
        reverse=True,
    )


@contextmanager
def run_lock(directory: Path) -> Iterator[None]:
    """Serializes writers so two browser tabs cannot interleave corrections."""
    descriptor = os.open(directory / ".lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        yield
    finally:
        os.close(descriptor)
