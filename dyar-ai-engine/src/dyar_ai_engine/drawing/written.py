"""Written dimensions and room labels from drawing text. Missing stays missing."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from pathlib import Path

from pypdf import PdfReader

from dyar_ai_engine.drawing.pdf_vectors import extract_segments, extract_text_spans
from dyar_ai_engine.drawing.types import DimensionAnnotation, PageClass, TextSpan

_METRE = re.compile(r"\d+\.\d{2}")
_MILLI = re.compile(r"(?<![\d.])\d{2,4}(?![\d.])")
_ROOM = (
    ("bathroom", ("حمام", "bathroom", "toilet", "w.c", "wc")),
    ("kitchen", ("مطبخ", "kitchen")),
    ("bedroom", ("نوم", "bedroom", "master", "ماستر")),
    (
        "living",
        ("صالة", "صاله", "معيشة", "reception", "living", "salon", "ريسبشن", "ريسيبشن", "استقبال"),
    ),
    ("dining", ("سفرة", "طعام", "dining")),
    ("terrace", ("تراس", "terrace", "بلكونة", "balcony")),
    ("corridor", ("corridor", "ممر")),
    ("dressing", ("dressing", "دريسنج")),
    ("storage", ("مخزن", "storage", "store room")),
    ("laundry", ("غسيل", "laundry")),
    ("office", ("مكتب", "office")),
    ("entrance", ("مدخل", "entrance", "lobby")),
    ("garage", ("جراج", "garage")),
    ("stair", ("سلم", "stair", "staircase")),
)
_HEIGHT = re.compile(r"(?:ارتفاع|height)\s*[:=]?\s*(\d+(?:\.\d+)?)", re.IGNORECASE)
_OPENING = re.compile(r"\b(door|window|باب|شباك)\b", re.IGNORECASE)
_CAD_SEGMENTS = 200
_CAD_NUMBERS = 20


@dataclass
class WrittenPage:
    page_index: int
    unit: str
    dimensions_m: list[Decimal] = field(default_factory=list)
    rooms: list[str] = field(default_factory=list)
    openings: list[str] = field(default_factory=list)
    heights_m: list[Decimal] = field(default_factory=list)
    labelled_areas_m2: list[Decimal] = field(default_factory=list)


@dataclass
class WrittenDrawing:
    path_name: str
    pages: list[WrittenPage]
    cad_like: bool
    rooms: list[str]
    room_count: int | None
    dimension_count: int
    unit: str | None
    opening_labels: int
    labelled_areas: int
    notes: list[str] = field(default_factory=list)


def split_dimensions(text: str) -> list[Decimal]:
    """Recover values that the PDF text extractor glued together."""
    found: list[Decimal] = []
    for match in _METRE.finditer(text.replace(",", ".")):
        try:
            found.append(Decimal(match.group(0)))
        except InvalidOperation:
            continue
    return found


def millimetre_values(text: str) -> list[Decimal]:
    found: list[Decimal] = []
    for match in _MILLI.finditer(text):
        value = Decimal(match.group(0))
        if Decimal("50") <= value <= Decimal("20000"):
            found.append(value)
    return found


def room_kind(text: str) -> str | None:
    folded = text.casefold()
    for kind, tokens in _ROOM:
        if any(token in folded for token in tokens):
            return kind
    return None


def written_heights(text: str) -> list[Decimal]:
    found: list[Decimal] = []
    for match in _HEIGHT.finditer(text.replace(",", ".")):
        try:
            value = Decimal(match.group(1))
        except InvalidOperation:
            continue
        if Decimal("1.8") <= value <= Decimal("6"):
            found.append(value)
    return found


def page_unit(metre_count: int, milli_count: int) -> str:
    if metre_count and metre_count >= milli_count:
        return "m"
    if milli_count >= 4 and milli_count > metre_count * 2:
        return "mm"
    if metre_count or milli_count:
        return "mixed"
    return "none"


def extract_written(path: Path, *, max_pages: int = 24) -> WrittenDrawing:
    reader = PdfReader(str(path))
    pages: list[WrittenPage] = []
    notes: list[str] = []
    cad_pages = 0
    for index, _page in enumerate(reader.pages[:max_pages]):
        try:
            spans = extract_text_spans(path, index)
            segments = extract_segments(path, index)
        except Exception:
            notes.append(f"page-{index}-unreadable")
            continue
        blob = " ".join(span.text for span in spans)
        metres = split_dimensions(blob)
        millis = millimetre_values(blob)
        unit = page_unit(len(metres), len(millis))
        if unit == "m":
            values = metres
        elif unit == "mm":
            values = [value / Decimal("1000") for value in millis]
        else:
            values = []
        rooms = [kind for span in spans if (kind := room_kind(span.text))]
        openings = [match.group(1).casefold() for match in _OPENING.finditer(blob)]
        heights = written_heights(blob)
        if len(segments) >= _CAD_SEGMENTS and (len(metres) + len(millis)) >= _CAD_NUMBERS:
            cad_pages += 1
        pages.append(
            WrittenPage(
                page_index=index,
                unit=unit,
                dimensions_m=values,
                rooms=rooms,
                openings=openings,
                heights_m=heights,
            )
        )
    plan = max(pages, key=lambda page: (len(page.rooms), len(page.dimensions_m)), default=None)
    rooms = list(plan.rooms) if plan is not None else []
    units = {page.unit for page in pages if page.unit in {"m", "mm"}}
    unit = units.pop() if len(units) == 1 else ("mixed" if units else None)
    if unit == "mixed":
        notes.append("pages disagree on metres versus millimetres")
        unit = plan.unit if plan is not None and plan.unit in {"m", "mm"} else None
        if unit:
            notes.append(f"plan page unit {unit}")
    if plan is not None and rooms:
        notes.append(f"room labels from page {plan.page_index}")
    return WrittenDrawing(
        path_name=path.name,
        pages=pages,
        cad_like=cad_pages > 0,
        rooms=rooms,
        room_count=len(rooms) or None,
        dimension_count=sum(len(page.dimensions_m) for page in pages),
        unit=unit,
        opening_labels=sum(len(page.openings) for page in pages),
        labelled_areas=0,
        notes=notes,
    )


def choose_cad_drawing(paths: list[Path]) -> Path | None:
    """Prefer a CAD sheet over a render deck. Never invent a drawing that is absent."""
    ranked: list[tuple[int, Path]] = []
    for path in paths:
        try:
            drawing = extract_written(path, max_pages=4)
        except Exception:
            continue
        score = drawing.dimension_count + (1000 if drawing.cad_like else 0)
        ranked.append((score, path))
    if not ranked:
        return None
    ranked.sort(key=lambda item: (-item[0], item[1].name))
    best_score, best = ranked[0]
    return best if best_score else None


def cad_page_unit(spans: list[TextSpan], declared: str) -> str:
    """Resolve mixed pages when one unit clearly dominates. Missing stays missing."""
    if declared in {"m", "mm"}:
        return declared
    blob = " ".join(span.text for span in spans)
    metres = split_dimensions(blob)
    millis = millimetre_values(blob)
    return page_unit(len(metres), len(millis))


def cad_dimensions(spans: list[TextSpan], unit: str) -> list[DimensionAnnotation]:
    """Unitless CAD numbers once the page unit is known. Missing unit stays missing."""
    unit = cad_page_unit(spans, unit)
    if unit not in {"m", "mm"}:
        return []
    found: list[DimensionAnnotation] = []
    for span in spans:
        if room_kind(span.text) or _OPENING.search(span.text):
            continue
        lowered = span.text.casefold()
        if any(token in lowered for token in (" mm", " cm", " m2", "m²", "متر")):
            continue
        if re.search(r"\d\s*m(?:\b|$)", lowered):
            continue
        if unit == "m":
            values = split_dimensions(span.text)
        else:
            values = [value / Decimal("1000") for value in millimetre_values(span.text)]
        if len(values) not in {1, 2}:
            continue
        for value in values:
            if value < Decimal("0.60") or value > Decimal("25"):
                continue
            found.append(
                DimensionAnnotation(
                    text=span.text,
                    value_m=value,
                    x_pt=span.x_pt,
                    y_pt=span.y_pt,
                    unit="m",
                )
            )
    return found


def page_evidence_score(spans: list[TextSpan], page_class: PageClass) -> int:
    """Prefer CAD sheets with room labels and written sizes over render decks."""
    blob = " ".join(span.text for span in spans)
    rooms = sum(1 for span in spans if room_kind(span.text))
    unit = page_unit(len(split_dimensions(blob)), len(millimetre_values(blob)))
    dims = len(cad_dimensions(spans, unit))
    class_bonus = 0
    if page_class in {"floor_plan", "ceiling_plan"}:
        class_bonus = 40
    elif page_class == "furniture":
        class_bonus = 15
    return class_bonus + rooms * 12 + min(dims, 80)


def nearby_pair(
    label: TextSpan, spans: list[TextSpan], *, radius: float = 80
) -> tuple[Decimal, Decimal] | None:
    """Two written sizes nearest a room label. One size, or a conflict, stays unknown."""
    hits: list[tuple[float, Decimal]] = []
    for span in spans:
        values = split_dimensions(span.text)
        if len(values) != 1:
            continue
        dx = span.x_pt - label.x_pt
        dy = span.y_pt - label.y_pt
        dist = (dx * dx + dy * dy) ** 0.5
        if dist <= radius:
            hits.append((dist, values[0]))
    hits.sort()
    unique = []
    for _dist, value in hits:
        if value not in unique:
            unique.append(value)
        if len(unique) == 2:
            return unique[0], unique[1]
    return None
