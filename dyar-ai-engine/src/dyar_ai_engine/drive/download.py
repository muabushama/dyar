"""Validated, resumable local writes. Never overwrite Drive originals."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.drive.checksums import compare_provider_checksums, md5_file, sha256_file
from dyar_ai_engine.drive.errors import DriveIncompleteDownloadError, DriveValidationError
from dyar_ai_engine.drive.mime import validate_magic
from dyar_ai_engine.drive.paths import resolve_under_root
from dyar_ai_engine.drive.types import DriveClient, EntryStatus, TreeEntry


def download_entry(
    client: DriveClient,
    entry: TreeEntry,
    *,
    data_root: Path,
    max_file_bytes: int,
) -> TreeEntry:
    if not entry.downloadable:
        if entry.status in {
            EntryStatus.DISCOVERED,
            EntryStatus.NAME_COLLISION,
        }:
            entry.status = EntryStatus.RECORDED_NOT_DOWNLOADED
        return entry
    if entry.size is not None and entry.size > max_file_bytes:
        entry.status = EntryStatus.FAILED
        entry.reasons.append(f"file exceeds DYAR_MAX_FILE_BYTES ({max_file_bytes})")
        return entry

    dest = resolve_under_root(data_root, entry.relative_path)
    if dest.exists() and dest.is_file() and _verified_existing(dest, entry, max_file_bytes):
        entry.status = EntryStatus.RESUMED
        entry.local_sha256 = sha256_file(dest)
        entry.local_bytes = dest.stat().st_size
        return entry

    partial = dest.with_name(dest.name + ".partial")
    if partial.exists():
        partial.unlink()
    dest.parent.mkdir(parents=True, exist_ok=True)
    written = client.download_to(entry.file_id, partial)
    _validate_download(partial, entry, written, max_file_bytes)
    if dest.exists():
        dest.unlink()
    partial.replace(dest)
    entry.local_sha256 = sha256_file(dest)
    entry.local_bytes = dest.stat().st_size
    entry.status = EntryStatus.DOWNLOADED
    return entry


def _verified_existing(dest: Path, entry: TreeEntry, max_file_bytes: int) -> bool:
    size = dest.stat().st_size
    if size > max_file_bytes:
        return False
    if entry.size is not None and size != entry.size:
        return False
    local_sha = sha256_file(dest)
    local_md5 = md5_file(dest)
    try:
        compare_provider_checksums(
            local_sha256=local_sha,
            local_md5=local_md5,
            provider_sha256=entry.sha256_checksum,
            provider_md5=entry.md5_checksum,
        )
    except Exception:
        return False
    prefix = dest.read_bytes()[:8]
    return validate_magic(entry.kind, prefix) is None


def _validate_download(
    path: Path,
    entry: TreeEntry,
    written: int,
    max_file_bytes: int,
) -> None:
    size = path.stat().st_size
    if written != size:
        path.unlink(missing_ok=True)
        raise DriveIncompleteDownloadError(
            "Downloader byte count does not match the local file size"
        )
    if size > max_file_bytes:
        path.unlink(missing_ok=True)
        raise DriveValidationError("Downloaded file exceeds DYAR_MAX_FILE_BYTES")
    if entry.size is not None and size != entry.size:
        path.unlink(missing_ok=True)
        raise DriveIncompleteDownloadError("Local size does not match Drive size metadata")
    if entry.size is None and size == 0:
        path.unlink(missing_ok=True)
        raise DriveIncompleteDownloadError("Download is empty and Drive did not provide a size")
    prefix = path.read_bytes()[:8]
    magic_reason = validate_magic(entry.kind, prefix)
    if magic_reason:
        path.unlink(missing_ok=True)
        raise DriveValidationError(magic_reason)
    local_sha = sha256_file(path)
    local_md5 = md5_file(path)
    compare_provider_checksums(
        local_sha256=local_sha,
        local_md5=local_md5,
        provider_sha256=entry.sha256_checksum,
        provider_md5=entry.md5_checksum,
    )
    entry.local_sha256 = local_sha
    entry.local_bytes = size
