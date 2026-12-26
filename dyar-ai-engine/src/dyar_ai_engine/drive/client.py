"""Official Google Drive API v3 client. Read-only. Pagination-aware."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from dyar_ai_engine.constants import DOWNLOAD_CHUNK_BYTES, DRIVE_READONLY_SCOPE
from dyar_ai_engine.drive.auth import build_readonly_credentials, load_service_account_info
from dyar_ai_engine.drive.errors import DriveError, DrivePermissionDeniedError
from dyar_ai_engine.drive.ids import assert_drive_id
from dyar_ai_engine.drive.retry import retryable_http_status, with_backoff
from dyar_ai_engine.drive.types import DriveFileMeta, ListPage

_FILE_FIELDS = (
    "id,name,mimeType,size,md5Checksum,sha256Checksum,parents,"
    "modifiedTime,shortcutDetails"
)
_LIST_FIELDS = f"nextPageToken, files({_FILE_FIELDS})"


def _http_status(exc: BaseException) -> int | None:
    resp = getattr(exc, "resp", None)
    status = getattr(resp, "status", None) if resp is not None else None
    return status if isinstance(status, int) else None


def _raise_for_http(exc: BaseException) -> None:
    status = _http_status(exc)
    if status == 403:
        raise DrivePermissionDeniedError(f"HTTP {status}") from exc
    if status in {401, 404}:
        raise DriveError(f"Google Drive HTTP {status}") from exc
    raise DriveError("Google Drive request failed") from exc


def _parse_size(raw: Any) -> int | None:
    if raw is None or raw == "":
        return None
    try:
        return int(raw)
    except (TypeError, ValueError) as exc:
        raise DriveError("Drive file size is not an integer") from exc


def meta_from_resource(resource: dict[str, Any]) -> DriveFileMeta:
    file_id = str(resource.get("id") or "")
    if not file_id:
        raise DriveError("Drive API returned a file without id")
    mime = str(resource.get("mimeType") or "")
    shortcut = resource.get("shortcutDetails") or {}
    target = shortcut.get("targetId")
    return DriveFileMeta(
        id=file_id,
        name=str(resource.get("name") or ""),
        mime_type=mime,
        size=_parse_size(resource.get("size")),
        md5_checksum=_optional_str(resource.get("md5Checksum")),
        sha256_checksum=_optional_str(resource.get("sha256Checksum")),
        parents=tuple(str(p) for p in (resource.get("parents") or ())),
        modified_time=_optional_str(resource.get("modifiedTime")),
        is_folder=mime == "application/vnd.google-apps.folder",
        is_shortcut=mime == "application/vnd.google-apps.shortcut",
        shortcut_target_id=str(target) if target else None,
    )


def _optional_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


class GoogleDriveClient:
    """Thin Drive v3 wrapper. Never requests a write scope."""

    def __init__(self, service: Any) -> None:
        self._service = service

    @classmethod
    def from_settings_json(cls, raw_json: str) -> GoogleDriveClient:
        info = load_service_account_info(raw_json)
        credentials = build_readonly_credentials(info)
        scopes = getattr(credentials, "scopes", None) or ()
        if DRIVE_READONLY_SCOPE not in scopes:
            raise DriveError("Service account credentials are not read-only")
        extra = [scope for scope in scopes if scope != DRIVE_READONLY_SCOPE]
        if extra:
            raise DriveError("Service account credentials include non-readonly scopes")
        try:
            from googleapiclient.discovery import build
        except ImportError as exc:
            raise DriveError(
                "google-api-python-client is not installed. "
                "Install dyar-ai-engine dependencies."
            ) from exc
        service = build(
            "drive",
            "v3",
            credentials=credentials,
            cache_discovery=False,
        )
        return cls(service)

    def get_metadata(self, file_id: str) -> DriveFileMeta:
        file_id = assert_drive_id(file_id, label="file id")

        def operation() -> DriveFileMeta:
            try:
                resource = (
                    self._service.files()
                    .get(
                        fileId=file_id,
                        fields=_FILE_FIELDS,
                        supportsAllDrives=True,
                    )
                    .execute()
                )
            except Exception as exc:
                if retryable_http_status(_http_status(exc)):
                    raise
                _raise_for_http(exc)
            return meta_from_resource(resource)

        return with_backoff(operation)

    def list_children(
        self,
        folder_id: str,
        *,
        page_token: str | None = None,
        page_size: int = 100,
    ) -> ListPage:
        folder_id = assert_drive_id(folder_id, label="folder id")

        def operation() -> ListPage:
            try:
                response = (
                    self._service.files()
                    .list(
                        q=f"'{folder_id}' in parents and trashed = false",
                        fields=_LIST_FIELDS,
                        pageSize=page_size,
                        pageToken=page_token or None,
                        supportsAllDrives=True,
                        includeItemsFromAllDrives=True,
                    )
                    .execute()
                )
            except Exception as exc:
                if retryable_http_status(_http_status(exc)):
                    raise
                _raise_for_http(exc)
            files = tuple(meta_from_resource(item) for item in response.get("files") or [])
            token = response.get("nextPageToken")
            return ListPage(
                files=files,
                next_page_token=str(token) if token else None,
            )

        return with_backoff(operation)

    def download_to(self, file_id: str, dest: Path) -> int:
        file_id = assert_drive_id(file_id, label="file id")
        dest = Path(dest)

        def operation() -> int:
            try:
                from googleapiclient.http import MediaIoBaseDownload
            except ImportError as exc:
                raise DriveError("google-api-python-client is not installed") from exc
            dest.parent.mkdir(parents=True, exist_ok=True)
            try:
                request = self._service.files().get_media(
                    fileId=file_id,
                    supportsAllDrives=True,
                )
                with dest.open("wb") as handle:
                    downloader = MediaIoBaseDownload(
                        handle,
                        request,
                        chunksize=DOWNLOAD_CHUNK_BYTES,
                    )
                    done = False
                    while not done:
                        _status, done = downloader.next_chunk()
                    return int(handle.tell())
            except Exception as exc:
                if retryable_http_status(_http_status(exc)):
                    raise
                _raise_for_http(exc)
            raise DriveError("Download ended without writing bytes")

        return with_backoff(operation)
