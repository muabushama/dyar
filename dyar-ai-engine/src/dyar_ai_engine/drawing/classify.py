"""Page classification from extracted text. No geometry invention."""

from __future__ import annotations

from dyar_ai_engine.drawing.types import PageClass, TextSpan

_FLOOR_AR = (
    "دور ارضي",
    "دور أرضي",
    "الدور الارضي",
    "الدور الأرضي",
    "دور اول",
    "دور أول",
    "دور ثاني",
    "دور ثانى",
    "مسقط افقي",
    "مسقط أفقي",
    "مخطط الدور",
    "مخطط ارضي",
    "مخطط أرضي",
)


def classify_page(spans: list[TextSpan]) -> PageClass:
    blob = " ".join(span.text for span in spans).casefold()
    if "ceiling plan" in blob or "rcp" in blob or "reflected" in blob or "سقف" in blob:
        return "ceiling_plan"
    if "floor plan" in blob or "ground floor" in blob or "first floor" in blob:
        return "floor_plan"
    if any(token in blob for token in _FLOOR_AR):
        return "floor_plan"
    if "elevation" in blob or "واجهة" in blob:
        return "elevation"
    if "section" in blob or "قطاع" in blob:
        return "section"
    if "furniture" in blob or "furnishing" in blob or "أثاث" in blob:
        return "furniture"
    if "lighting" in blob or "إنارة" in blob:
        return "lighting"
    if "plan" in blob or "layout" in blob or "مخطط" in blob:
        return "floor_plan"
    if "دور" in blob and any(token in blob for token in ("ارض", "أرض", "اول", "أول", "ثاني")):
        return "floor_plan"
    return "other"
