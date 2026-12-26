"""SHA-256 of local bytes. Compare provider checksums when Drive supplies them."""

from __future__ import annotations

import hashlib
from pathlib import Path

from dyar_ai_engine.drive.errors import DriveChecksumMismatchError

CHUNK_BYTES = 1024 * 1024


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(CHUNK_BYTES)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def md5_file(path: Path) -> str:
    digest = hashlib.md5(usedforsecurity=False)
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(CHUNK_BYTES)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def sha256_bytes(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def compare_provider_checksums(
    *,
    local_sha256: str,
    local_md5: str,
    provider_sha256: str | None,
    provider_md5: str | None,
) -> None:
    """Raise if a provider hash is present and does not match. Missing hashes are ok."""
    if provider_sha256:
        expected = provider_sha256.strip().lower()
        if expected and expected != local_sha256.lower():
            raise DriveChecksumMismatchError(
                "Provider SHA-256 does not match the downloaded file"
            )
    if provider_md5:
        expected_md5 = provider_md5.strip().lower()
        if expected_md5 and expected_md5 != local_md5.lower():
            raise DriveChecksumMismatchError(
                "Provider MD5 does not match the downloaded file"
            )
