"""2D/3D PDF structural audit. Does not extract certificate targets."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.audit.issues import Issue, IssueCode
from dyar_ai_engine.audit.roles import FileRole


def audit_pdf(path: Path, *, anon_id: str, role: FileRole) -> list[Issue]:
    from pypdf import PdfReader

    issues: list[Issue] = []
    try:
        reader = PdfReader(str(path))
    except Exception:
        return [
            Issue(
                code=IssueCode.UNREADABLE_PDF,
                anon_id=anon_id,
                role=str(role),
                detail=path.name,
            )
        ]
    if getattr(reader, "is_encrypted", False):
        issues.append(
            Issue(
                code=IssueCode.UNREADABLE_PDF,
                anon_id=anon_id,
                role=str(role),
                detail=f"{path.name} encrypted",
            )
        )
        return issues
    pages = len(reader.pages)
    if pages < 1:
        issues.append(
            Issue(
                code=IssueCode.UNREADABLE_PDF,
                anon_id=anon_id,
                role=str(role),
                detail=f"{path.name} no pages",
            )
        )
    text = ""
    for page in reader.pages[:3]:
        extracted = page.extract_text() or ""
        text += extracted
    missing_scale = "1:" not in text and "scale" not in text.lower() and "مقياس" not in text
    if role is FileRole.PDF_2D and missing_scale:
        issues.append(
            Issue(
                code=IssueCode.MISSING_SCALE,
                anon_id=anon_id,
                role=str(role),
                detail=path.name,
            )
        )
    return issues
