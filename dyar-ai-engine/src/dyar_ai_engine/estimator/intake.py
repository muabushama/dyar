"""Validate untrusted uploads by content and stage them inside one run's private folder."""

from __future__ import annotations

import hashlib
import io
import re
import unicodedata
import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Literal

from pypdf import PdfReader

from dyar_ai_engine.estimator.storage import private_directory, write_private
from dyar_ai_engine.estimator.types import EstimatorError, SourceDocument

Role = Literal["info", "drawing", "design", "spec", "price_book"]

MEGABYTE = 1024 * 1024
MAX_PDF_BYTES = 200 * MEGABYTE
MAX_TEXT_BYTES = 2 * MEGABYTE
MAX_BOOK_BYTES = 20 * MEGABYTE
MAX_BOOK_UNPACKED_BYTES = 200 * MEGABYTE
MAX_BOOK_MEMBERS = 2000
MAX_PDF_PAGES = 600
MAX_FILES_PER_ROLE = 20
MAX_TOTAL_BYTES = 800 * MEGABYTE

_ALLOWED: dict[Role, frozenset[str]] = {
    "info": frozenset({"pdf", "txt"}),
    "spec": frozenset({"pdf", "txt"}),
    "drawing": frozenset({"pdf"}),
    "design": frozenset({"pdf"}),
    "price_book": frozenset({"xlsx", "sqlite"}),
}
_ROLE_AR: dict[Role, str] = {
    "info": "بيانات المشروع",
    "spec": "المواصفات",
    "drawing": "المخططات",
    "design": "التصميم الداخلي",
    "price_book": "دفتر الأسعار",
}
_CERTIFICATE_NAME = re.compile(r"مستخلص|certificate|payment[ _-]*cert", re.IGNORECASE)
_CERTIFICATE_TEXT = ("مستخلص ختام", "مستخلص جار", "مستخلص رقم", "payment certificate")
_FORBIDDEN_MEMBERS = ("vbaproject", "externallinks/", "embeddings/", "activex/", "connections.xml")


@dataclass(frozen=True)
class Upload:
    """One untrusted file. The name is only ever shown, never used as a path."""

    name: str
    data: bytes

    @classmethod
    def from_path(cls, path: Path) -> Upload:
        if not path.is_file():
            raise EstimatorError(f"الملف غير موجود: {display_name(path.name)}")
        if path.stat().st_size > MAX_PDF_BYTES:
            raise EstimatorError(f"الملف أكبر من الحد المسموح: {display_name(path.name)}")
        return cls(name=path.name, data=path.read_bytes())


@dataclass(frozen=True)
class StagedFile:
    document: SourceDocument
    path: Path
    md5: str


def display_name(name: str) -> str:
    base = re.split(r"[\\/]", name or "")[-1]
    clean = "".join(ch for ch in base if unicodedata.category(ch)[0] != "C").strip()
    return clean[:120] or "ملف بدون اسم"


def sniff(data: bytes) -> str:
    """File kind from content. The extension is never trusted."""
    if b"%PDF-" in data[:1024]:
        return "pdf"
    if data.startswith(b"SQLite format 3\x00"):
        return "sqlite"
    if data.startswith(b"PK\x03\x04"):
        return "xlsx" if _is_workbook(data) else "zip"
    return "txt" if decode_text(data) is not None else "unknown"


def decode_text(data: bytes) -> str | None:
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        encodings = ["utf-16"]
    elif b"\x00" in data:
        return None
    else:
        encodings = ["utf-8-sig", "cp1256"]
    for encoding in encodings:
        try:
            text = data.decode(encoding)
        except UnicodeDecodeError:
            continue
        controls = sum(ch < " " and ch not in "\t\r\n\f" for ch in text)
        return text if controls == 0 else None
    return None


def stage_uploads(groups: dict[Role, list[Upload]], directory: Path) -> list[StagedFile]:
    total = sum(len(item.data) for items in groups.values() for item in items)
    if total > MAX_TOTAL_BYTES:
        raise EstimatorError("مجموع أحجام الملفات أكبر من الحد المسموح.")
    private_directory(directory)
    staged: list[StagedFile] = []
    seen: set[tuple[Role, str]] = set()
    for role, uploads in groups.items():
        if len(uploads) > MAX_FILES_PER_ROLE:
            raise EstimatorError(
                f"عدد ملفات {_ROLE_AR[role]} أكبر من الحد المسموح ({MAX_FILES_PER_ROLE})."
            )
        for upload in uploads:
            digest = hashlib.sha256(upload.data).hexdigest()
            if (role, digest) in seen:
                continue
            seen.add((role, digest))
            order = sum(item.document.role == role for item in staged) + 1
            staged.append(_stage_one(role, upload, digest, order, directory))
    return staged


def _stage_one(
    role: Role, upload: Upload, digest: str, order: int, directory: Path
) -> StagedFile:
    name = display_name(upload.name)
    kind = _validated_kind(role, name, upload.data)
    data = upload.data
    pages = None
    if kind == "pdf":
        pages = _check_pdf(name, data)
    elif kind == "txt":
        text = decode_text(data) or ""
        if not text.strip():
            raise EstimatorError(f"الملف النصي فارغ: {name}")
        _refuse_certificate_text(name, text)
        # Arabic Windows text files are often cp1256; the extractor reads UTF-8 only.
        data = text.encode("utf-8")
    stored = f"{role.replace('_', '-')}-{order:02d}.{kind}"
    path = directory / stored
    write_private(path, data)
    return StagedFile(
        document=SourceDocument(
            role=role,
            display_name=name,
            stored_name=stored,
            sha256=digest,
            size=len(upload.data),
            pages=pages,
        ),
        path=path,
        md5=hashlib.md5(upload.data, usedforsecurity=False).hexdigest(),
    )


def _validated_kind(role: Role, name: str, data: bytes) -> str:
    if not data:
        raise EstimatorError(f"الملف فارغ: {name}")
    kind = sniff(data)
    allowed = _ALLOWED[role]
    if kind not in allowed:
        wanted = " أو ".join(sorted(item.upper() for item in allowed))
        raise EstimatorError(
            f"محتوى الملف «{name}» ليس من النوع المطلوب في خانة {_ROLE_AR[role]}. "
            f"المسموح: {wanted}."
        )
    limit = {"pdf": MAX_PDF_BYTES, "txt": MAX_TEXT_BYTES}.get(kind, MAX_BOOK_BYTES)
    if len(data) > limit:
        raise EstimatorError(
            f"حجم الملف «{name}» أكبر من الحد المسموح ({limit // MEGABYTE} ميجابايت)."
        )
    if _CERTIFICATE_NAME.search(name):
        raise _certificate_error(name)
    return kind


def _check_pdf(name: str, data: bytes) -> int:
    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
        if reader.is_encrypted:
            raise EstimatorError(f"الملف «{name}» محمي بكلمة مرور. ارفع نسخة غير محمية.")
        pages = len(reader.pages)
        first = reader.pages[0] if pages else None
    except EstimatorError:
        raise
    except Exception as exc:
        raise EstimatorError(f"ملف PDF تالف أو غير مقروء: {name}") from exc
    if first is None:
        raise EstimatorError(f"ملف PDF لا يحتوي على صفحات: {name}")
    if pages > MAX_PDF_PAGES:
        raise EstimatorError(
            f"الملف «{name}» يحتوي على {pages} صفحة، والحد المسموح {MAX_PDF_PAGES}."
        )
    try:
        text = first.extract_text() or ""
    except Exception:
        # Dense vector plans exceed pypdf's parsing budget; the page count is enough here.
        text = ""
    _refuse_certificate_text(name, text[:2000])
    return pages


def _refuse_certificate_text(name: str, text: str) -> None:
    folded = " ".join(text.split()).casefold()
    if any(marker in folded for marker in _CERTIFICATE_TEXT):
        raise _certificate_error(name)


def _certificate_error(name: str) -> EstimatorError:
    return EstimatorError(
        f"الملف «{name}» يبدو مستخلصاً. المستخلص الفعلي لا يُستخدم أبداً كمدخل للتقدير."
    )


def _is_workbook(data: bytes) -> bool:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = archive.infolist()
    except (zipfile.BadZipFile, ValueError, OSError):
        return False
    names = {item.filename for item in members}
    if "[Content_Types].xml" not in names or "xl/workbook.xml" not in names:
        return False
    if len(members) > MAX_BOOK_MEMBERS:
        return False
    if sum(item.file_size for item in members) > MAX_BOOK_UNPACKED_BYTES:
        return False
    for name in names:
        if ".." in PurePosixPath(name).parts or name.startswith("/"):
            return False
        if any(marker in name.casefold() for marker in _FORBIDDEN_MEMBERS):
            return False
    return True
