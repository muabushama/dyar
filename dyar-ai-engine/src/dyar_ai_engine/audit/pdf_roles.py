"""Refine PDF roles from local bytes. Does not invent missing drawings."""

from __future__ import annotations

from pathlib import Path

from pypdf import PdfReader

from dyar_ai_engine.audit.identity import ProjectRecord
from dyar_ai_engine.audit.roles import FileRole


def refine_pdf_roles(records: list[ProjectRecord]) -> None:
    for record in records:
        drawing_pdfs = [
            item
            for item in record.files
            if item.role in {FileRole.PDF_2D, FileRole.PDF_3D} and item.path.is_file()
        ]
        if FileRole.PDF_3D in record.roles:
            continue
        image_heavy = [item for item in drawing_pdfs if _image_heavy(item.path)]
        plan_like = [item for item in drawing_pdfs if item not in image_heavy]
        if image_heavy and plan_like:
            for item in image_heavy:
                item.role = FileRole.PDF_3D


def _image_heavy(path: Path) -> bool:
    try:
        reader = PdfReader(str(path), strict=False)
    except Exception:
        return False
    pages = len(reader.pages)
    if pages < 8:
        return False
    text_chars = 0
    image_count = 0
    for page in reader.pages:
        try:
            text_chars += len((page.extract_text() or "").strip())
        except Exception:
            continue
        try:
            image_count += len(page.images)
        except Exception:
            continue
    return image_count >= pages and text_chars < 80 * pages
