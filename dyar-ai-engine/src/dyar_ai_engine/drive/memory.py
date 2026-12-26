"""In-memory Drive client for tests and synthetic runs. No network."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.drive.errors import DrivePermissionDeniedError
from dyar_ai_engine.drive.types import DriveFileMeta, ListPage

FOLDER_MIME = "application/vnd.google-apps.folder"
SHORTCUT_MIME = "application/vnd.google-apps.shortcut"


def memory_meta(
    file_id: str,
    name: str,
    mime: str,
    *,
    parent: str | None = None,
    size: int | None = None,
    md5: str | None = None,
    sha256: str | None = None,
    shortcut_target: str | None = None,
) -> DriveFileMeta:
    return DriveFileMeta(
        id=file_id,
        name=name,
        mime_type=mime,
        size=size,
        md5_checksum=md5,
        sha256_checksum=sha256,
        parents=(parent,) if parent else (),
        modified_time=None,
        is_folder=mime == FOLDER_MIME,
        is_shortcut=mime == SHORTCUT_MIME,
        shortcut_target_id=shortcut_target,
    )


class MemoryDriveClient:
    def __init__(self) -> None:
        self.files: dict[str, DriveFileMeta] = {}
        self.children: dict[str, list[str]] = {}
        self.blobs: dict[str, bytes] = {}
        self.permission_denied: set[str] = set()
        self.truncate: dict[str, int] = {}
        self.list_calls = 0

    def add(self, item: DriveFileMeta, blob: bytes | None = None) -> None:
        self.files[item.id] = item
        if item.parents:
            self.children.setdefault(item.parents[0], []).append(item.id)
        if blob is not None:
            self.blobs[item.id] = blob
            if item.size is None:
                self.files[item.id] = memory_meta(
                    item.id,
                    item.name,
                    item.mime_type,
                    parent=item.parents[0] if item.parents else None,
                    size=len(blob),
                    md5=item.md5_checksum,
                    sha256=item.sha256_checksum,
                    shortcut_target=item.shortcut_target_id,
                )

    def get_metadata(self, file_id: str) -> DriveFileMeta:
        if file_id in self.permission_denied:
            raise DrivePermissionDeniedError(f"HTTP 403 file {file_id}")
        return self.files[file_id]

    def list_children(
        self,
        folder_id: str,
        *,
        page_token: str | None = None,
        page_size: int = 100,
    ) -> ListPage:
        self.list_calls += 1
        if folder_id in self.permission_denied:
            raise DrivePermissionDeniedError(f"HTTP 403 folder {folder_id}")
        ids = self.children.get(folder_id, [])
        start = int(page_token or 0)
        chunk = ids[start : start + page_size]
        nxt = str(start + page_size) if start + page_size < len(ids) else None
        return ListPage(files=tuple(self.files[i] for i in chunk), next_page_token=nxt)

    def download_to(self, file_id: str, dest: Path) -> int:
        if file_id in self.permission_denied:
            raise DrivePermissionDeniedError(f"HTTP 403 file {file_id}")
        payload = self.blobs[file_id]
        if file_id in self.truncate:
            payload = payload[: self.truncate[file_id]]
        dest = Path(dest)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(payload)
        return len(payload)
