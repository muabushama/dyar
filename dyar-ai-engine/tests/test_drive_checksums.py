from pathlib import Path

import pytest

from dyar_ai_engine.drive.checksums import (
    compare_provider_checksums,
    md5_file,
    sha256_file,
)
from dyar_ai_engine.drive.errors import DriveChecksumMismatchError


def test_sha256_and_provider_match(tmp_path: Path) -> None:
    path = tmp_path / "a.bin"
    path.write_bytes(b"SYNTHETIC")
    local_sha = sha256_file(path)
    local_md5 = md5_file(path)
    compare_provider_checksums(
        local_sha256=local_sha,
        local_md5=local_md5,
        provider_sha256=local_sha,
        provider_md5=local_md5,
    )


def test_provider_checksum_mismatch(tmp_path: Path) -> None:
    path = tmp_path / "a.bin"
    path.write_bytes(b"SYNTHETIC")
    with pytest.raises(DriveChecksumMismatchError, match="SHA-256"):
        compare_provider_checksums(
            local_sha256=sha256_file(path),
            local_md5=md5_file(path),
            provider_sha256="0" * 64,
            provider_md5=None,
        )


def test_missing_provider_checksums_are_ok(tmp_path: Path) -> None:
    path = tmp_path / "a.bin"
    path.write_bytes(b"SYNTHETIC")
    compare_provider_checksums(
        local_sha256=sha256_file(path),
        local_md5=md5_file(path),
        provider_sha256=None,
        provider_md5=None,
    )
