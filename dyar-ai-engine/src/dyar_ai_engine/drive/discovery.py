"""Recursive Drive traversal with pagination. Records every item; never silent-skips."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

from dyar_ai_engine.drive.errors import DriveError, DrivePathTraversalError, DriveValidationError
from dyar_ai_engine.drive.ids import assert_drive_id
from dyar_ai_engine.drive.mime import classify_mime, is_downloadable, not_downloaded_reason
from dyar_ai_engine.drive.paths import disambiguate_name, relative_posix, sanitize_segment
from dyar_ai_engine.drive.types import (
    DriveClient,
    DriveFileMeta,
    EntryStatus,
    FileKind,
    TreeEntry,
)


@dataclass
class DiscoveryResult:
    root_id: str
    root_name: str
    entries: list[TreeEntry] = field(default_factory=list)
    project_folders: list[TreeEntry] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    @property
    def counts(self) -> dict[str, int]:
        folders = sum(1 for e in self.entries if e.kind is FileKind.FOLDER)
        files = sum(1 for e in self.entries if e.kind is not FileKind.FOLDER)
        downloadable = sum(1 for e in self.entries if e.downloadable)
        other = sum(
            1
            for e in self.entries
            if e.kind in {FileKind.OTHER_BINARY, FileKind.GOOGLE_WORKSPACE, FileKind.SHORTCUT}
        )
        failed = sum(1 for e in self.entries if e.status is EntryStatus.FAILED)
        collisions = sum(1 for e in self.entries if e.name_collision)
        duplicate_ids = sum(1 for e in self.entries if e.duplicate_id)
        return {
            "folders": folders,
            "files": files,
            "downloadable": downloadable,
            "other_types": other,
            "failed": failed,
            "name_collisions": collisions,
            "duplicate_ids": duplicate_ids,
            "project_folders": len(self.project_folders),
            "errors": len(self.errors),
        }


def iter_pages(client: DriveClient, folder_id: str, *, page_size: int):
    token: str | None = None
    seen_tokens: set[str] = set()
    while True:
        page = client.list_children(folder_id, page_token=token, page_size=page_size)
        yield page
        token = page.next_page_token
        if not token:
            return
        if token in seen_tokens:
            raise DriveError("Drive pagination token repeated; refusing to loop")
        seen_tokens.add(token)


def discover_dataset(
    client: DriveClient,
    root_id: str,
    *,
    page_size: int = 100,
) -> DiscoveryResult:
    root_id = assert_drive_id(root_id, label="folder id")
    root_meta = client.get_metadata(root_id)
    if not root_meta.is_folder:
        raise DriveValidationError("DYAR_DRIVE_FOLDER_ID does not point to a folder")
    try:
        root_name = sanitize_segment(root_meta.name) if root_meta.name else "drive-root"
    except DrivePathTraversalError:
        root_name = f"drive-root-{root_id[:8]}"

    result = DiscoveryResult(root_id=root_id, root_name=root_name)
    seen_ids: dict[str, TreeEntry] = {}
    visited_folders: set[str] = set()
    queue: deque[tuple[str, tuple[str, ...]]] = deque([(root_id, ())])

    while queue:
        folder_id, parts = queue.popleft()
        if folder_id in visited_folders:
            result.errors.append(f"folder cycle at {folder_id}")
            result.entries.append(
                TreeEntry(
                    file_id=folder_id,
                    name=folder_id,
                    relative_path=relative_posix(*parts) if parts else folder_id,
                    mime_type="application/vnd.google-apps.folder",
                    kind=FileKind.FOLDER,
                    size=None,
                    md5_checksum=None,
                    sha256_checksum=None,
                    parent_id=None,
                    status=EntryStatus.CYCLE,
                    reasons=["folder cycle; not traversed again"],
                )
            )
            continue
        visited_folders.add(folder_id)
        siblings: set[str] = set()
        try:
            children = _list_all(client, folder_id, page_size=page_size)
        except Exception as exc:
            result.errors.append(f"list failed for folder {folder_id}: {type(exc).__name__}")
            raise
        for meta in children:
            _ingest_child(result, seen_ids, queue, siblings, folder_id, parts, meta)

    result.project_folders = [
        entry
        for entry in result.entries
        if entry.kind is FileKind.FOLDER and entry.parent_id == root_id
    ]
    return result


def _list_all(client: DriveClient, folder_id: str, *, page_size: int) -> list[DriveFileMeta]:
    items: list[DriveFileMeta] = []
    for page in iter_pages(client, folder_id, page_size=page_size):
        items.extend(page.files)
    return items


def _ingest_child(
    result: DiscoveryResult,
    seen_ids: dict[str, TreeEntry],
    queue: deque[tuple[str, tuple[str, ...]]],
    siblings: set[str],
    parent_id: str,
    parts: tuple[str, ...],
    meta: DriveFileMeta,
) -> None:
    reasons: list[str] = []
    status = EntryStatus.DISCOVERED
    name_collision = False
    duplicate_id = False
    try:
        if not meta.id:
            raise DriveValidationError("Drive item missing file id")
        display_name = meta.name
        taken_before = set(siblings)
        local_name = disambiguate_name(display_name, meta.id, siblings)
        name_collision = local_name not in taken_before and local_name != sanitize_segment(
            display_name
        )
        if name_collision:
            reasons.append("duplicate name in the same folder; local name includes file id")
            status = EntryStatus.NAME_COLLISION
        rel = relative_posix(*(parts + (local_name,)))
        kind = classify_mime(meta.mime_type)
        downloadable = is_downloadable(kind)
        if not downloadable:
            reasons.append(not_downloaded_reason(kind))
        if meta.id in seen_ids:
            duplicate_id = True
            status = EntryStatus.DUPLICATE_ID
            reasons.append(
                f"duplicate Drive file id; first path {seen_ids[meta.id].relative_path}"
            )
            downloadable = False
        entry = TreeEntry(
            file_id=meta.id,
            name=display_name,
            relative_path=rel,
            mime_type=meta.mime_type,
            kind=kind,
            size=meta.size,
            md5_checksum=meta.md5_checksum,
            sha256_checksum=meta.sha256_checksum,
            parent_id=parent_id,
            status=status,
            reasons=reasons,
            name_collision=name_collision,
            duplicate_id=duplicate_id,
            downloadable=downloadable,
        )
        result.entries.append(entry)
        if not duplicate_id:
            seen_ids[meta.id] = entry
            if kind is FileKind.FOLDER:
                queue.append((meta.id, parts + (local_name,)))
    except DrivePathTraversalError as exc:
        result.errors.append(f"unsafe name for id {meta.id}")
        result.entries.append(
            TreeEntry(
                file_id=meta.id or "unknown",
                name=meta.name,
                relative_path=f"rejected/{meta.id or 'unknown'}",
                mime_type=meta.mime_type,
                kind=classify_mime(meta.mime_type),
                size=meta.size,
                md5_checksum=meta.md5_checksum,
                sha256_checksum=meta.sha256_checksum,
                parent_id=parent_id,
                status=EntryStatus.FAILED,
                reasons=[f"path rejected: {exc}"],
                downloadable=False,
            )
        )
