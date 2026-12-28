"""Calibrate metres-per-point from written dimensions vs vector lengths."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.drawing.types import DimensionAnnotation, ScaleResult, VectorSegment

_RATIO_TOLERANCE = Decimal("0.05")


def calibrate_scale(
    dimensions: list[DimensionAnnotation],
    segments: list[VectorSegment],
    printed_denominator: Decimal | None = None,
) -> ScaleResult:
    paired = _from_dimensions(dimensions, segments)
    if paired.complete:
        if printed_denominator is not None:
            candidate = _from_printed(printed_denominator)
            if (
                candidate.meters_per_point is not None
                and paired.meters_per_point is not None
            ):
                spread = abs(
                    candidate.meters_per_point - paired.meters_per_point
                ) / paired.meters_per_point
                if spread > _RATIO_TOLERANCE:
                    paired.conflicts.append("printed scale disagrees with written dimensions")
                    paired.complete = False
                    paired.source = "conflicting_printed_and_written"
        return paired
    if printed_denominator is not None:
        printed = _from_printed(printed_denominator)
        printed.complete = False
        printed.conflicts.append("printed scale is a candidate until written dimensions confirm it")
        return printed
    return paired


def _from_printed(denominator: Decimal) -> ScaleResult:
    metres_per_point = (denominator * Decimal("0.0254")) / Decimal("72")
    return ScaleResult(
        meters_per_point=metres_per_point,
        source="printed_ratio_unverified",
        conflicts=[],
        complete=False,
    )


def _from_dimensions(
    dimensions: list[DimensionAnnotation],
    segments: list[VectorSegment],
) -> ScaleResult:
    if not dimensions or not segments:
        return ScaleResult(
            meters_per_point=None,
            source="none",
            conflicts=["no written dimension paired with a vector length"],
            complete=False,
        )
    walls = _merged_wall_segments(segments)
    ratios: list[Decimal] = []
    notes: list[str] = []
    for dim in dimensions:
        nearest = _nearest_length_pt(dim, walls)
        if nearest is None or nearest == 0:
            continue
        ratio = dim.value_m / nearest
        ratios.append(ratio)
        notes.append(f"{dim.text} -> {nearest}pt")
    if not ratios:
        return ScaleResult(
            meters_per_point=None,
            source="unpaired_dimensions",
            conflicts=["written dimensions did not match a nearby vector"],
            complete=False,
        )
    low, high = min(ratios), max(ratios)
    if low == 0:
        return ScaleResult(
            meters_per_point=None,
            source="invalid_ratio",
            conflicts=["zero scale ratio"],
            complete=False,
        )
    spread = (high - low) / low
    if spread > _RATIO_TOLERANCE:
        return ScaleResult(
            meters_per_point=None,
            source="conflicting_dimensions",
            conflicts=[
                f"scale ratios disagree by {spread} (> {_RATIO_TOLERANCE})",
                *notes,
            ],
            complete=False,
        )
    mean = sum(ratios, Decimal("0")) / Decimal(len(ratios))
    return ScaleResult(
        meters_per_point=mean,
        source="written_dimension_to_vector",
        conflicts=[],
        complete=True,
    )


def _merged_wall_segments(segments: list[VectorSegment]) -> list[VectorSegment]:
    """Join collinear fragments (door/window gaps) into full wall spans."""
    horizontals: dict[float, list[tuple[float, float]]] = {}
    verticals: dict[float, list[tuple[float, float]]] = {}
    for seg in segments:
        if abs(seg.y1_pt - seg.y2_pt) <= 1:
            horizontals.setdefault(round(seg.y1_pt, 1), []).append(
                (min(seg.x1_pt, seg.x2_pt), max(seg.x1_pt, seg.x2_pt))
            )
        elif abs(seg.x1_pt - seg.x2_pt) <= 1:
            verticals.setdefault(round(seg.x1_pt, 1), []).append(
                (min(seg.y1_pt, seg.y2_pt), max(seg.y1_pt, seg.y2_pt))
            )
    merged: list[VectorSegment] = []
    for y_pt, spans in horizontals.items():
        lo = min(start for start, _end in spans)
        hi = max(end for _start, end in spans)
        merged.append(VectorSegment(x1_pt=lo, y1_pt=y_pt, x2_pt=hi, y2_pt=y_pt, source="vector"))
    for x_pt, spans in verticals.items():
        lo = min(start for start, _end in spans)
        hi = max(end for _start, end in spans)
        merged.append(VectorSegment(x1_pt=x_pt, y1_pt=lo, x2_pt=x_pt, y2_pt=hi, source="vector"))
    return merged or segments


def _nearest_length_pt(
    dim: DimensionAnnotation,
    segments: list[VectorSegment],
) -> Decimal | None:
    best: tuple[Decimal, Decimal] | None = None
    for seg in segments:
        length = _length_pt(seg)
        if length < 8:
            continue
        mid_x = (Decimal(str(seg.x1_pt)) + Decimal(str(seg.x2_pt))) / 2
        mid_y = (Decimal(str(seg.y1_pt)) + Decimal(str(seg.y2_pt))) / 2
        dx = mid_x - Decimal(str(dim.x_pt))
        dy = mid_y - Decimal(str(dim.y_pt))
        dist = (dx * dx + dy * dy).sqrt()
        if best is None or dist < best[0]:
            best = (dist, length)
    if best is None:
        return None
    return best[1]


def _length_pt(seg: VectorSegment) -> Decimal:
    dx = Decimal(str(seg.x2_pt)) - Decimal(str(seg.x1_pt))
    dy = Decimal(str(seg.y2_pt)) - Decimal(str(seg.y1_pt))
    return (dx * dx + dy * dy).sqrt()
