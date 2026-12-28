"""Inference-time features. Never reads a target certificate."""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

from pypdf import PdfReader

from dyar_ai_engine.drawing.dimensions import parse_printed_scale
from dyar_ai_engine.drawing.types import TextSpan
from dyar_ai_engine.etl.taxonomy import classify_family, normalize_description


@dataclass
class InferenceContext:
    indoor_area_m2: Decimal | None = None
    outdoor_area_m2: Decimal | None = None
    roof_area_m2: Decimal | None = None
    property_type: str | None = None
    room_names: list[str] = field(default_factory=list)
    dimension_texts: list[str] = field(default_factory=list)
    printed_scale: Decimal | None = None
    design_families: list[str] = field(default_factory=list)
    sources_checked: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)


def extract_inference(
    *,
    info: Path | None,
    drawing: Path | None,
    design: Path | None,
) -> InferenceContext:
    ctx = InferenceContext()
    if info is not None and info.is_file():
        ctx.sources_checked.append(f"info:{info.name}")
        _from_text(ctx, info.read_text(encoding="utf-8", errors="ignore"))
    else:
        ctx.sources_checked.append("info:absent")
    if drawing is not None and drawing.is_file():
        ctx.sources_checked.append(f"drawing:{drawing.name}")
        _from_pdf(ctx, drawing)
    else:
        ctx.sources_checked.append("drawing:absent")
        ctx.missing.append("2d_drawing")
    if design is not None and design.is_file():
        ctx.sources_checked.append(f"design:{design.name}")
        _from_pdf(ctx, design)
        try:
            from dyar_ai_engine.mvp.vision_local import candidate_families_from_pdf

            ctx.design_families = candidate_families_from_pdf(design)
        except Exception:
            ctx.design_families = []
    else:
        ctx.sources_checked.append("design:absent")
    for field_name in ("indoor_area_m2", "outdoor_area_m2", "roof_area_m2", "property_type"):
        if getattr(ctx, field_name) is None:
            ctx.missing.append(field_name)
    return ctx


def _from_text(ctx: InferenceContext, text: str) -> None:
    folded = normalize_description(text)
    if "فيلا" in folded or "villa" in folded:
        ctx.property_type = ctx.property_type or "villa"
    if "شقه" in folded or "شقة" in folded or "apartment" in folded:
        ctx.property_type = ctx.property_type or "apartment"
    _areas(ctx, folded)


def _from_pdf(ctx: InferenceContext, path: Path) -> None:
    try:
        reader = PdfReader(str(path))
    except Exception:
        ctx.missing.append(f"unreadable:{path.name}")
        return
    blobs: list[str] = []
    spans: list[TextSpan] = []
    for index, page in enumerate(reader.pages[:12]):
        try:
            text = page.extract_text() or ""
        except Exception:
            text = ""
        blobs.append(text)
        for line in text.splitlines():
            stripped = line.strip()
            if stripped:
                spans.append(TextSpan(text=stripped, x_pt=0, y_pt=float(index), size_pt=10))
                if any(token in normalize_description(stripped) for token in _ROOM_TOKENS):
                    ctx.room_names.append(stripped[:80])
                if any(ch.isdigit() for ch in stripped) and any(
                    unit in stripped.casefold() for unit in ("m", "متر", "مم")
                ):
                    ctx.dimension_texts.append(stripped[:80])
    joined = "\n".join(blobs)
    _from_text(ctx, joined)
    scale = parse_printed_scale(spans)
    if scale is not None:
        ctx.printed_scale = scale
        ctx.sources_checked.append("printed_scale_unverified")


_ROOM_TOKENS = (
    "غرفه",
    "غرفة",
    "صاله",
    "صالة",
    "مطبخ",
    "حمام",
    "living",
    "kitchen",
    "bedroom",
    "bath",
)


def _areas(ctx: InferenceContext, folded: str) -> None:
    import re

    for label, attr in (
        ("مساحه داخلي", "indoor_area_m2"),
        ("مساحة داخلية", "indoor_area_m2"),
        ("indoor", "indoor_area_m2"),
        ("مساحه خارجي", "outdoor_area_m2"),
        ("outdoor", "outdoor_area_m2"),
        ("مساحه السطح", "roof_area_m2"),
        ("roof", "roof_area_m2"),
    ):
        if label not in folded:
            continue
        match = re.search(rf"{re.escape(label)}[^\d]{{0,12}}(\d+(?:[.,]\d+)?)", folded)
        if not match:
            continue
        number = Decimal(match.group(1).replace(",", "."))
        if getattr(ctx, attr) is None:
            setattr(ctx, attr, number)
    _ = classify_family
