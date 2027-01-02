"""Inference-time features. Never reads a target certificate."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

from pypdf import PdfReader

from dyar_ai_engine.drawing.dimensions import parse_printed_scale
from dyar_ai_engine.drawing.types import TextSpan
from dyar_ai_engine.etl.taxonomy import normalize_description
from dyar_ai_engine.mvp.drawing_qty import DrawingFeatures, read_drawing_features


@dataclass
class InferenceContext:
    indoor_area_m2: Decimal | None = None
    outdoor_area_m2: Decimal | None = None
    roof_area_m2: Decimal | None = None
    property_type: str | None = None
    room_names: list[str] = field(default_factory=list)
    room_types: list[str] = field(default_factory=list)
    room_count: int | None = None
    dimension_texts: list[str] = field(default_factory=list)
    printed_scale: Decimal | None = None
    design_families: list[str] = field(default_factory=list)
    scope_families: list[str] = field(default_factory=list)
    finish_tokens: list[str] = field(default_factory=list)
    blob: str = ""
    sources_checked: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    observations: list[object] = field(default_factory=list)
    drawing: DrawingFeatures = field(default_factory=DrawingFeatures)
    external_factors: dict[str, object] = field(default_factory=dict)

    def family_set(self) -> set[str]:
        """Text/scope families only. Colour heuristics stay evidence, not exclusive scope."""
        return set(self.scope_families)

    def vision_families(self) -> set[str]:
        return set(self.design_families)


def extract_inference(
    *,
    info: Path | None,
    drawing: Path | None,
    design: Path | None,
    engineering: bool = True,
) -> InferenceContext:
    ctx = InferenceContext()
    if info is not None and info.is_file():
        ctx.sources_checked.append(f"info:{info.name}")
        if info.suffix.lower() == ".pdf":
            _from_pdf(ctx, info)
        else:
            _from_text(ctx, info.read_text(encoding="utf-8", errors="ignore"))
    else:
        ctx.sources_checked.append("info:absent")
    if drawing is not None and drawing.is_file():
        ctx.sources_checked.append(f"drawing:{drawing.name}")
        _from_pdf(ctx, drawing)
        _from_drawing_features(ctx, drawing, engineering=engineering)
    else:
        ctx.sources_checked.append("drawing:absent")
        ctx.missing.append("2d_drawing")
    if design is not None and design.is_file():
        ctx.sources_checked.append(f"design:{design.name}")
        _from_pdf(ctx, design)
        _from_vision(ctx, design)
    else:
        ctx.sources_checked.append("design:absent")
    _finalize_scope(ctx)
    for field_name in ("indoor_area_m2", "outdoor_area_m2", "roof_area_m2", "property_type"):
        if getattr(ctx, field_name) is None:
            ctx.missing.append(field_name)
    return ctx


def _from_drawing_features(ctx: InferenceContext, path: Path, *, engineering: bool = True) -> None:
    features = read_drawing_features(path, engineering=engineering)
    ctx.drawing = features
    ctx.sources_checked.append(f"written:{path.name}")
    if features.dimension_count:
        ctx.sources_checked.append(f"written_dimensions:{features.dimension_count}")
    for kind in features.rooms:
        if kind not in ctx.room_types:
            ctx.room_types.append(kind)
    if features.rooms and ctx.room_count is None:
        ctx.room_count = len(features.rooms)
    measured = (
        features.floor_area_m2,
        features.ceiling_area_m2,
        features.wall_area_m2,
        features.perimeter_m,
        features.door_count,
        features.window_count,
    )
    if any(value is not None for value in measured):
        ctx.sources_checked.append("engineering_quantities")
    else:
        ctx.missing.append("drawing_quantities")


def _from_vision(ctx: InferenceContext, path: Path) -> None:
    try:
        from dyar_ai_engine.mvp.vision_local import observe_pdf
        from dyar_ai_engine.mvp.vision_providers import load_vision_provider

        provider = load_vision_provider()
        ctx.sources_checked.append(f"vision:{provider.name}:{provider.model_id}")
        if not provider.enabled or not provider.local_only:
            ctx.sources_checked.append("vision:remote-disabled")
            return
        observations = observe_pdf(path, provider, source_document=path.name)
        ctx.observations = observations
        families: set[str] = set()
        for obs in observations:
            families.update(obs.families)
            if obs.floor_finish:
                families.add(obs.floor_finish)
            if obs.wall_finish:
                families.add(obs.wall_finish)
            if obs.gypsum_board:
                families.add("gypsum_board")
            if obs.kitchen_cabinetry:
                families.add("kitchen")
        ctx.design_families = sorted(families)
    except Exception:
        ctx.design_families = []


def _from_text(ctx: InferenceContext, text: str) -> None:
    folded = normalize_description(text)
    ctx.blob = f"{ctx.blob}\n{folded}".strip()
    if "فيلا" in folded or "villa" in folded:
        ctx.property_type = ctx.property_type or "villa"
    if "شقه" in folded or "شقة" in folded or "apartment" in folded:
        ctx.property_type = ctx.property_type or "apartment"
    _areas(ctx, folded)
    _rooms(ctx, folded)
    _finishes(ctx, folded)


def _from_pdf(ctx: InferenceContext, path: Path) -> None:
    try:
        reader = PdfReader(str(path))
    except Exception:
        ctx.missing.append(f"unreadable:{path.name}")
        return
    blobs: list[str] = []
    spans: list[TextSpan] = []
    for index, page in enumerate(reader.pages[:16]):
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
    "master",
    "terrace",
    "روف",
    "سطح",
)

_ROOM_TYPES = (
    ("kitchen", ("مطبخ", "kitchen")),
    ("bathroom", ("حمام", "bath", "toilet", "دورة")),
    ("bedroom", ("غرفه", "غرفة", "bedroom", "master")),
    ("living", ("صاله", "صالة", "living", "salon", "مجلس")),
    ("terrace", ("تراس", "terrace", "روف", "سطح")),
)

_FINISH_HINTS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("paint", ("دهان", "paint", "plastic")),
    ("gypsum_ceiling", ("جبس", "gypsum", "سقف")),
    ("ceramic_tile", ("سيراميك", "ceramic")),
    ("porcelain_tile", ("بورسلين", "porcelain")),
    ("marble", ("رخام", "marble")),
    ("kitchen", ("مطبخ", "kitchen")),
    ("door", ("باب", "door")),
    ("window", ("شباك", "window")),
    ("lighting", ("اضاءة", "إضاءة", "lighting", "spot")),
    ("cladding", ("تجاليد", "cladding", "wood")),
    ("electrical", ("كهرباء", "electrical")),
    ("plumbing", ("سباكة", "plumbing")),
    ("waterproofing", ("عزل", "waterproof")),
    ("plaster", ("محارة", "plaster")),
)


def _rooms(ctx: InferenceContext, folded: str) -> None:
    for kind, tokens in _ROOM_TYPES:
        if any(token in folded for token in tokens) and kind not in ctx.room_types:
            ctx.room_types.append(kind)
    unique_names = []
    seen = set()
    for name in ctx.room_names:
        key = normalize_description(name)[:40]
        if key and key not in seen:
            seen.add(key)
            unique_names.append(name)
    ctx.room_names = unique_names[:40]
    guessed = len(ctx.room_types) or len(unique_names)
    if guessed:
        ctx.room_count = max(ctx.room_count or 0, guessed)


def _finishes(ctx: InferenceContext, folded: str) -> None:
    for family, tokens in _FINISH_HINTS:
        if any(token in folded for token in tokens):
            if family not in ctx.scope_families:
                ctx.scope_families.append(family)
            ctx.finish_tokens.append(family)


def _finalize_scope(ctx: InferenceContext) -> None:
    if "bathroom" in ctx.room_types:
        for family in ("ceramic_tile", "plumbing"):
            if family not in ctx.scope_families:
                ctx.scope_families.append(family)
    if "kitchen" in ctx.room_types and "kitchen" not in ctx.scope_families:
        ctx.scope_families.append("kitchen")
    if "living" in ctx.room_types or "bedroom" in ctx.room_types:
        for family in ("paint", "plaster"):
            if family not in ctx.scope_families:
                ctx.scope_families.append(family)


def _areas(ctx: InferenceContext, folded: str) -> None:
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
        match = re.search(
            rf"{re.escape(label)}[^\d]{{0,12}}(\d{{1,3}}(?:,\d{{3}})+(?:\.\d+)?|\d+(?:[.,]\d+)?)",
            folded,
        )
        if not match:
            continue
        raw = match.group(1)
        # "1,200" is a thousands separator; "12,5" is a decimal comma.
        separator = "" if re.fullmatch(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?", raw) else "."
        number = Decimal(raw.replace(",", separator))
        if getattr(ctx, attr) is None:
            setattr(ctx, attr, number)
