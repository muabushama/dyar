"""Parse written dimension annotations. Never infer an unstated size."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

from dyar_ai_engine.drawing.types import DimensionAnnotation, TextSpan

_DIM = re.compile(
    r"(?P<value>\d+(?:[.,]\d+)?)\s*(?P<unit>mm|cm|m2|m²|متر|م|m)(?:\b|$)",
    re.IGNORECASE,
)
_PRINTED_SCALE = re.compile(
    r"(?:scale|مقياس)?\s*1\s*[:/]\s*(?P<den>\d{1,4})",
    re.IGNORECASE,
)
_HEIGHT = re.compile(
    r"(?:h\s*[:=]\s*|height\s*[:=]\s*|ارتفاع(?:\s*صافي)?\s*[:=]?\s*|صافي\s*ارتفاع\s*[:=]?\s*)"
    r"(?P<value>\d+(?:[.,]\d+)?)\s*(?P<unit>mm|cm|m|متر|م)?",
    re.IGNORECASE,
)
_OPENING = re.compile(
    r"(?P<kind>door|window|باب|شباك)\s*(?P<w>\d+(?:[.,]\d+)?)\s*(?:x|×)?\s*(?P<h>\d+(?:[.,]\d+)?)?",
    re.IGNORECASE,
)


def parse_decimal(text: str) -> Decimal:
    return Decimal(text.replace(",", "."))


def parse_dimensions(spans: list[TextSpan]) -> list[DimensionAnnotation]:
    found: list[DimensionAnnotation] = []
    for span in spans:
        lowered = span.text.casefold()
        if _HEIGHT.search(span.text) or _OPENING.search(span.text):
            continue
        if "plan" in lowered:
            continue
        for match in _DIM.finditer(span.text):
            unit = match.group("unit").casefold()
            if unit in {"m2", "m²"}:
                continue
            try:
                raw = parse_decimal(match.group("value"))
            except InvalidOperation:
                continue
            metres = _to_metres(raw, unit)
            if metres is None:
                continue
            found.append(
                DimensionAnnotation(
                    text=span.text,
                    value_m=metres,
                    x_pt=span.x_pt,
                    y_pt=span.y_pt,
                    unit="m",
                )
            )
    return found


def parse_printed_scale(spans: list[TextSpan]) -> Decimal | None:
    """Return the scale denominator (50 for 1:50). Not a verified PDF scale."""
    for span in spans:
        match = _PRINTED_SCALE.search(span.text.replace(" ", ""))
        if not match:
            match = _PRINTED_SCALE.search(span.text)
        if not match:
            continue
        try:
            denom = Decimal(match.group("den"))
        except InvalidOperation:
            continue
        if denom <= 0:
            continue
        return denom
    return None


def parse_height_m(spans: list[TextSpan]) -> Decimal | None:
    for span in spans:
        match = _HEIGHT.search(span.text)
        if not match:
            continue
        try:
            value = parse_decimal(match.group("value"))
        except InvalidOperation:
            continue
        unit = (match.group("unit") or "m").casefold()
        metres = _to_metres(value, unit)
        if metres is not None:
            return metres
    return None


def parse_opening_labels(
    spans: list[TextSpan],
) -> list[tuple[str, Decimal, Decimal | None, TextSpan]]:
    hits: list[tuple[str, Decimal, Decimal | None, TextSpan]] = []
    for span in spans:
        match = _OPENING.search(span.text)
        if not match:
            continue
        kind_raw = match.group("kind").casefold()
        kind = "door" if kind_raw in {"door", "باب"} else "window"
        width = parse_decimal(match.group("w"))
        height = parse_decimal(match.group("h")) if match.group("h") else None
        hits.append((kind, width, height, span))
    return hits


def _to_metres(value: Decimal, unit: str) -> Decimal | None:
    key = unit.replace("²", "2").casefold()
    if key in {"m", "متر", "م"}:
        return value
    if key == "cm":
        return value / Decimal("100")
    if key == "mm":
        return value / Decimal("1000")
    return None
