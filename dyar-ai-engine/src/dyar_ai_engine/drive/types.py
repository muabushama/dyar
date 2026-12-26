"""Drive metadata types. No file contents."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Protocol


class FileKind(StrEnum):
    FOLDER = "folder"
    PRIMARY_PDF = "primary_pdf"
    PRIMARY_TXT = "primary_txt"
    PRIMARY_XLSX = "primary_xlsx"
    OTHER_BINARY = "other_binary"
    GOOGLE_WORKSPACE = "google_workspace"
    SHORTCUT = "shortcut"


class EntryStatus(StrEnum):
    DISCOVERED = "discovered"
    DOWNLOADED = "downloaded"
    RESUMED = "resumed"
    RECORDED_NOT_DOWNLOADED = "recorded_not_downloaded"
    FAILED = "failed"
    NAME_COLLISION = "name_collision"
    DUPLICATE_ID = "duplicate_id"
    CYCLE = "cycle"


@dataclass(frozen=True)
class DriveFileMeta:
    id: str
    name: str
    mime_type: str
    size: int | None
    md5_checksum: str | None
    sha256_checksum: str | None
    parents: tuple[str, ...]
    modified_time: str | None
    is_folder: bool
    is_shortcut: bool
    shortcut_target_id: str | None = None


@dataclass(frozen=True)
class ListPage:
    files: tuple[DriveFileMeta, ...]
    next_page_token: str | None


@dataclass
class TreeEntry:
    file_id: str
    name: str
    relative_path: str
    mime_type: str
    kind: FileKind
    size: int | None
    md5_checksum: str | None
    sha256_checksum: str | None
    parent_id: str | None
    status: EntryStatus
    reasons: list[str] = field(default_factory=list)
    local_sha256: str | None = None
    local_bytes: int | None = None
    name_collision: bool = False
    duplicate_id: bool = False
    downloadable: bool = False


class DriveClient(Protocol):
    def get_metadata(self, file_id: str) -> DriveFileMeta: ...

    def list_children(
        self,
        folder_id: str,
        *,
        page_token: str | None = None,
        page_size: int = 100,
    ) -> ListPage: ...

    def download_to(self, file_id: str, dest: object) -> int: ...
