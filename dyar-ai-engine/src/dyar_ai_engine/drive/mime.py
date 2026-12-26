"""MIME classification. PDF/TXT/XLSX are primary; every other type is recorded."""

from __future__ import annotations

from dyar_ai_engine.drive.types import FileKind

FOLDER_MIME = "application/vnd.google-apps.folder"
SHORTCUT_MIME = "application/vnd.google-apps.shortcut"
GOOGLE_APPS_PREFIX = "application/vnd.google-apps."

PDF_MIME = "application/pdf"
TXT_MIME = "text/plain"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

PRIMARY_MIME_TO_KIND: dict[str, FileKind] = {
    PDF_MIME: FileKind.PRIMARY_PDF,
    TXT_MIME: FileKind.PRIMARY_TXT,
    XLSX_MIME: FileKind.PRIMARY_XLSX,
}

PDF_MAGIC = b"%PDF"
XLSX_MAGIC = b"PK"


def classify_mime(mime_type: str) -> FileKind:
    mime = (mime_type or "").strip()
    if mime == FOLDER_MIME:
        return FileKind.FOLDER
    if mime == SHORTCUT_MIME:
        return FileKind.SHORTCUT
    if mime in PRIMARY_MIME_TO_KIND:
        return PRIMARY_MIME_TO_KIND[mime]
    if mime.startswith(GOOGLE_APPS_PREFIX):
        return FileKind.GOOGLE_WORKSPACE
    return FileKind.OTHER_BINARY


def is_downloadable(kind: FileKind) -> bool:
    return kind in {
        FileKind.PRIMARY_PDF,
        FileKind.PRIMARY_TXT,
        FileKind.PRIMARY_XLSX,
        FileKind.OTHER_BINARY,
    }


def validate_magic(kind: FileKind, payload_prefix: bytes) -> str | None:
    """Return a reason if magic bytes do not match the declared kind."""
    if kind is FileKind.PRIMARY_PDF and not payload_prefix.startswith(PDF_MAGIC):
        return "declared PDF MIME but content does not start with %PDF"
    if kind is FileKind.PRIMARY_XLSX and not payload_prefix.startswith(XLSX_MAGIC):
        return "declared XLSX MIME but content is not a ZIP/OOXML container"
    return None


def not_downloaded_reason(kind: FileKind) -> str:
    if kind is FileKind.FOLDER:
        return "folder"
    if kind is FileKind.SHORTCUT:
        return (
            "shortcut recorded but not followed; following shortcuts could escape "
            "the authorized folder"
        )
    if kind is FileKind.GOOGLE_WORKSPACE:
        return (
            "Google Workspace native file recorded but not exported; binary "
            "download is unavailable without creating a derivative"
        )
    return "not a downloadable binary"
