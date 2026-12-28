"""Filename/MIME classification. Does not read certificate target values."""

from __future__ import annotations

from enum import StrEnum
from pathlib import Path

from dyar_ai_engine.drive.mime import classify_mime
from dyar_ai_engine.drive.types import FileKind


class FileRole(StrEnum):
    PROJECT_INFO = "project_info"
    PDF_2D = "pdf_2d"
    PDF_3D = "pdf_3d"
    XLSX_CERTIFICATE = "xlsx_certificate"
    BOQ = "boq"
    SCHEDULE = "schedule"
    OTHER = "other"


_PDF_3D = (
    "3d",
    "3-d",
    "iso",
    "perspective",
    "ثلاثي",
    "interior design",
    "3d design",
)
_PDF_2D = ("2d", "2-d", "plan", "layout", "مخطط", "floor", "elevation")
_CERT = ("cert", "certificate", "شهادة", "مستخلص", "مستخلصات", "payment")
_BOQ = ("boq", "quantit", "كميات", "كمية", "فرش", "تجاليد")
_INFO = ("info", "بيانات", "readme", "project")
_POST = ("as-built", "asbuilt", "as built", "بعد التنفيذ", "handover")
_ADMIN_PDF = (
    "عقد",
    "شهادة",
    "شهاده",
    "جدول",
    "template",
    "دفعات",
    "حساب",
)
_SCHEDULE_STEMS = frozenset(
    {"rooms", "room-schedule", "room_schedule", "openings", "materials", "جدول-غرف"}
)

COMPLETE_ROLES = frozenset(
    {FileRole.PROJECT_INFO, FileRole.PDF_2D, FileRole.PDF_3D, FileRole.XLSX_CERTIFICATE}
)
REAL_COMPLETE_ROLES = frozenset(
    {FileRole.PDF_2D, FileRole.PDF_3D, FileRole.XLSX_CERTIFICATE}
)
TARGET_ROLES = frozenset({FileRole.XLSX_CERTIFICATE, FileRole.BOQ})
NON_PROJECT_FOLDERS = frozenset({"template"})


def _haystack(relative: str) -> str:
    return relative.replace("\\", "/").lower()


def classify_role(relative: str, mime_type: str | None = None) -> FileRole:
    text = _haystack(relative)
    suffix = Path(relative).suffix.lower()
    kind = classify_mime(mime_type or "")
    info_named = any(token in text for token in _INFO)
    spreadsheet = suffix in {".xlsx", ".xlsm", ".pdf"}
    if suffix in {".txt", ".md"} or (info_named and not spreadsheet):
        return FileRole.PROJECT_INFO
    if suffix == ".pdf" or kind is FileKind.PRIMARY_PDF:
        if any(token in text for token in _ADMIN_PDF):
            return FileRole.OTHER
        if any(token in text for token in _PDF_3D):
            return FileRole.PDF_3D
        if any(token in text for token in _PDF_2D):
            return FileRole.PDF_2D
        return FileRole.PDF_2D
    stem = Path(relative).stem.lower()
    if suffix in {".xlsx", ".xlsm"} or kind is FileKind.PRIMARY_XLSX:
        if stem in _SCHEDULE_STEMS or stem.startswith("room-schedule"):
            return FileRole.SCHEDULE
        if any(token in text for token in _CERT):
            return FileRole.XLSX_CERTIFICATE
        if any(token in text for token in _BOQ):
            return FileRole.BOQ
        return FileRole.XLSX_CERTIFICATE
    return FileRole.OTHER


def is_post_construction(relative: str) -> bool:
    return any(token in _haystack(relative) for token in _POST)


def guess_mime(relative: str) -> str:
    suffix = Path(relative).suffix.lower()
    return {
        ".pdf": "application/pdf",
        ".txt": "text/plain",
        ".md": "text/plain",
        ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ".xlsm": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ".zip": "application/zip",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".dwg": "application/acad",
        ".dxf": "image/vnd.dxf",
    }.get(suffix, "application/octet-stream")
