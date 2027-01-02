"""2D extraction pipeline. Vector PDF first; no invented dimensions."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from pypdf import PdfReader

from dyar_ai_engine.drawing.classify import classify_page
from dyar_ai_engine.drawing.dimensions import (
    parse_dimensions,
    parse_height_m,
    parse_opening_labels,
    parse_printed_scale,
)
from dyar_ai_engine.drawing.duplicates import assign_area_roles
from dyar_ai_engine.drawing.overlays import write_overlay
from dyar_ai_engine.drawing.pdf_vectors import extract_segments, extract_text_spans
from dyar_ai_engine.drawing.quantities import drafts_from_rooms
from dyar_ai_engine.drawing.reconstruct import reconstruct_rooms
from dyar_ai_engine.drawing.scale import calibrate_scale
from dyar_ai_engine.drawing.symbols import detect_symbols
from dyar_ai_engine.drawing.synthetic import write_synthetic_drawing_pdf
from dyar_ai_engine.drawing.types import CanonicalDrawing, PageClass, ReviewStatus, ScaleResult
from dyar_ai_engine.drawing.written import (
    cad_dimensions,
    millimetre_values,
    page_evidence_score,
    page_unit,
    split_dimensions,
)
from dyar_ai_engine.pdf import load_pdf_backend


@dataclass
class ExtractionRun:
    drawing: CanonicalDrawing
    overlay: Path | None


def extract_drawing(
    path: Path,
    *,
    drawing_id: str,
    artifact_root: Path,
    marker: str = "SYNTHETIC",
    review_status: ReviewStatus = "unreviewed",
    reviewer: str | None = None,
    write_overlay_image: bool = True,
    max_pages: int | None = None,
) -> CanonicalDrawing:
    backend = load_pdf_backend()
    rooms = []
    symbols = []
    page_classes: dict[int, PageClass] = {}
    conflicts: list[str] = []
    incomplete: list[str] = []
    used_vector = False
    last_scale = ScaleResult(meters_per_point=None, source="none", complete=False)
    try:
        reader = PdfReader(str(path))
        page_count = len(reader.pages)
    except Exception:
        drawing = CanonicalDrawing(
            drawing_id=drawing_id,
            marker=marker,
            pdf_backend=backend.name,
            extraction_mode="raster",
            review_status=review_status,
            reviewer=reviewer,
            scale=last_scale,
            incomplete=["unreadable-pdf"],
            notes="Phase 3 vector extraction. Missing sizes stay missing.",
        )
        drawing.verified = False
        return drawing
    limit = page_count if max_pages is None else min(page_count, max_pages)
    scanned: list[tuple[int, list, PageClass]] = []
    for index in range(limit):
        try:
            spans = extract_text_spans(path, index)
        except Exception:
            incomplete.append(f"page-{index}-unreadable")
            continue
        page_class = classify_page(spans)
        page_classes[index] = page_class
        scanned.append((index, spans, page_class))
    chosen = _choose_pages(scanned)
    for index, spans, page_class in chosen:
        try:
            segments = extract_segments(path, index)
        except Exception:
            incomplete.append(f"page-{index}-unreadable")
            continue
        if segments:
            used_vector = True
        else:
            incomplete.append(f"page-{index}-no-vectors")
        if len(segments) > 4000:
            segments = sorted(
                segments,
                key=lambda seg: (seg.x2_pt - seg.x1_pt) ** 2 + (seg.y2_pt - seg.y1_pt) ** 2,
                reverse=True,
            )[:4000]
        dimensions = parse_dimensions(spans)
        blob = " ".join(span.text for span in spans)
        unit = page_unit(len(split_dimensions(blob)), len(millimetre_values(blob)))
        cad = cad_dimensions(spans, unit)
        dimensions = [*dimensions, *cad]
        printed = parse_printed_scale(spans)
        scale = calibrate_scale(dimensions, segments, printed_denominator=printed)
        last_scale = scale
        if scale.conflicts:
            conflicts.extend(f"page {index}: {item}" for item in scale.conflicts)
        if not scale.complete:
            incomplete.append(f"page-{index}-scale")
        height = parse_height_m(spans)
        labels = parse_opening_labels(spans)
        page_rooms = reconstruct_rooms(
            page_index=index,
            page_class=page_class,
            segments=segments,
            spans=spans,
            scale=scale,
            height_m=height,
            opening_labels=labels,
            cad_dimensions=dimensions,
        )
        rooms.extend(page_rooms)
        symbols.extend(detect_symbols(spans, segments))
    rooms = assign_area_roles(rooms)
    quantities = drafts_from_rooms(rooms)
    drawing = CanonicalDrawing(
        drawing_id=drawing_id,
        marker=marker,
        pdf_backend=backend.name,
        extraction_mode="vector" if used_vector else "raster",
        review_status=review_status,
        reviewer=reviewer,
        scale=last_scale,
        page_classes=page_classes,
        rooms=rooms,
        symbols=symbols,
        quantities=quantities,
        conflicts=conflicts,
        incomplete=sorted(set(incomplete)),
        notes="Phase 3 vector extraction. Missing sizes stay missing.",
    )
    if write_overlay_image:
        overlay = write_overlay(drawing, artifact_root)
        drawing.overlay_path = str(overlay)
    drawing.verified = _verified(drawing)
    return drawing


def _choose_pages(
    scanned: list[tuple[int, list, PageClass]],
) -> list[tuple[int, list, PageClass]]:
    """CAD evidence first. A furniture sheet with written sizes beats an empty title page."""
    if not scanned:
        return []
    ranked = sorted(
        scanned,
        key=lambda item: (-page_evidence_score(item[1], item[2]), item[0]),
    )
    chosen: list[tuple[int, list, PageClass]] = []
    seen: set[int] = set()
    for item in ranked:
        if item[0] in seen:
            continue
        chosen.append(item)
        seen.add(item[0])
        if len(chosen) >= 8:
            break
    ceilings = [item for item in ranked if item[2] == "ceiling_plan" and item[0] not in seen]
    if ceilings and not any(item[2] == "ceiling_plan" for item in chosen):
        chosen[-1] = ceilings[0]
    return chosen or scanned[:4]


def extract_synthetic_drawings(artifact_root: Path, data_root: Path) -> ExtractionRun:
    pdf = write_synthetic_drawing_pdf(data_root / "synthetic-drawing.pdf")
    drawing = extract_drawing(
        pdf,
        drawing_id="SYN-DWG-001",
        artifact_root=artifact_root,
        marker="SYNTHETIC",
        review_status="engine_synthetic",
        reviewer=None,
    )
    return ExtractionRun(drawing=drawing, overlay=Path(drawing.overlay_path or ""))


def _verified(drawing: CanonicalDrawing) -> bool:
    if drawing.review_status == "unreviewed":
        return False
    if drawing.conflicts:
        return False
    floor = next((item for item in drawing.quantities if item.name == "floor_area"), None)
    if floor is None or floor.value is None:
        return False
    if drawing.review_status == "engine_synthetic":
        return drawing.marker == "SYNTHETIC"
    if drawing.review_status == "engineer_reviewed":
        return bool(drawing.reviewer)
    return False
