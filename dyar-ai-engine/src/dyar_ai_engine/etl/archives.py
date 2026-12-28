"""Safe ZIP inspection and extraction. Never executes archive members."""

from __future__ import annotations

import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

MAX_MEMBER_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 256 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100.0
MAX_NESTED_ARCHIVES = 0
MAX_MEMBERS = 500


class ArchiveSafetyError(ValueError):
    """Archive rejected by path, size, or compression limits."""


@dataclass
class ArchiveMember:
    inner_name: str
    dest: Path
    size: int
    skipped: str | None = None


def safe_extract_zip(archive_path: Path, dest_root: Path) -> list[ArchiveMember]:
    dest_root = dest_root.resolve()
    dest_root.mkdir(parents=True, exist_ok=True)
    extracted: list[ArchiveMember] = []
    total = 0
    with zipfile.ZipFile(archive_path) as archive:
        infos = archive.infolist()
        if len(infos) > MAX_MEMBERS:
            raise ArchiveSafetyError("archive member count exceeds limit")
        for info in infos:
            name = info.filename.replace("\\", "/")
            if name.endswith("/"):
                continue
            nested = Path(name).suffix.lower() in {".zip", ".rar", ".7z"}
            if nested and MAX_NESTED_ARCHIVES <= 0:
                extracted.append(
                    ArchiveMember(
                        inner_name=name,
                        dest=dest_root,
                        size=0,
                        skipped="nested_archive",
                    )
                )
                continue
            target = _safe_member_path(dest_root, name)
            uncompressed = int(info.file_size)
            compressed = max(int(info.compress_size), 1)
            if uncompressed > MAX_MEMBER_BYTES:
                extracted.append(
                    ArchiveMember(
                        inner_name=name,
                        dest=target,
                        size=uncompressed,
                        skipped="member_too_large",
                    )
                )
                continue
            ratio = uncompressed / compressed
            if ratio > MAX_COMPRESSION_RATIO:
                extracted.append(
                    ArchiveMember(
                        inner_name=name,
                        dest=target,
                        size=uncompressed,
                        skipped="compression_ratio",
                    )
                )
                continue
            if total + uncompressed > MAX_TOTAL_BYTES:
                raise ArchiveSafetyError("archive total extracted size exceeds limit")
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, target.open("wb") as handle:
                remaining = uncompressed
                while remaining > 0:
                    chunk = source.read(min(1024 * 1024, remaining))
                    if not chunk:
                        break
                    handle.write(chunk)
                    remaining -= len(chunk)
            total += uncompressed
            extracted.append(ArchiveMember(inner_name=name, dest=target, size=uncompressed))
    return extracted


def _safe_member_path(dest_root: Path, name: str) -> Path:
    posix = PurePosixPath(name)
    if posix.is_absolute() or ".." in posix.parts:
        raise ArchiveSafetyError("archive path traversal rejected")
    target = (dest_root / Path(*posix.parts)).resolve()
    if dest_root not in target.parents and target != dest_root:
        raise ArchiveSafetyError("archive member escaped destination root")
    return target
