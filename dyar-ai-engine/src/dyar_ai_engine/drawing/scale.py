"""Calibrate metres-per-point from written dimensions vs vector lengths."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.drawing.types import DimensionAnnotation, ScaleResult, VectorSegment

_RATIO_TOLERANCE = Decimal("0.05")
_MIN_SEG_PT = Decimal("8")
_MAX_PAIR_DIST_PT = Decimal("120")
_MIN_MPP = Decimal("0.002")
_MAX_MPP = Decimal("0.15")
_MIN_DIM_M = Decimal("0.60")
_MAX_DIM_M = Decimal("25")
_GAP_PT = 80.0


def calibrate_scale(
    dimensions: list[DimensionAnnotation],
    segments: list[VectorSegment],
    printed_denominator: Decimal | None = None,
) -> ScaleResult:
    paired = _from_dimensions(dimensions, segments)
    if paired.complete:
        # Printed ratio is a candidate only. Written dimension-to-vector is the
        # verified calibration; a title-block 1:N must not void it.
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
    usable = [dim for dim in dimensions if _MIN_DIM_M <= dim.value_m <= _MAX_DIM_M]
    ratios: list[Decimal] = []
    notes: list[str] = []
    for dim in usable:
        nearest = _nearest_length_pt(dim, walls)
        if nearest is None or nearest == 0:
            continue
        ratio = dim.value_m / nearest
        if ratio < _MIN_MPP or ratio > _MAX_MPP:
            continue
        ratios.append(ratio)
        notes.append(f"{dim.value_m}m -> {nearest}pt")
    if not ratios:
        return ScaleResult(
            meters_per_point=None,
            source="unpaired_dimensions",
            conflicts=[],
            complete=False,
        )
    kept = _agreeing_ratios(ratios)
    if len(kept) < 2:
        return ScaleResult(
            meters_per_point=None,
            source="conflicting_dimensions",
            conflicts=[
                f"scale ratios disagree ({len(ratios)} pairings, {len(kept)} in consensus)",
                *notes[:12],
            ],
            complete=False,
        )
    mean = sum(kept, Decimal("0")) / Decimal(len(kept))
    return ScaleResult(
        meters_per_point=mean,
        source="written_dimension_to_vector",
        conflicts=[],
        complete=True,
    )


def _agreeing_ratios(ratios: list[Decimal]) -> list[Decimal]:
    """Keep the largest cluster whose members agree within the ratio tolerance."""
    ordered = sorted(ratios)
    best: list[Decimal] = []
    for index, low in enumerate(ordered):
        if low == 0:
            continue
        cluster = [value for value in ordered[index:] if (value - low) / low <= _RATIO_TOLERANCE]
        if len(cluster) > len(best):
            best = cluster
    return best


def _merged_wall_segments(segments: list[VectorSegment]) -> list[VectorSegment]:
    """Join nearby collinear fragments. Do not span the whole page on one line."""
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
        for lo, hi in _join_adjacent(spans):
            merged.append(
                VectorSegment(x1_pt=lo, y1_pt=y_pt, x2_pt=hi, y2_pt=y_pt, source="vector")
            )
    for x_pt, spans in verticals.items():
        for lo, hi in _join_adjacent(spans):
            merged.append(
                VectorSegment(x1_pt=x_pt, y1_pt=lo, x2_pt=x_pt, y2_pt=hi, source="vector")
            )
    return merged or segments


def _join_adjacent(spans: list[tuple[float, float]]) -> list[tuple[float, float]]:
    if not spans:
        return []
    ordered = sorted(spans)
    out = [[ordered[0][0], ordered[0][1]]]
    for start, end in ordered[1:]:
        if start <= out[-1][1] + _GAP_PT:
            out[-1][1] = max(out[-1][1], end)
        else:
            out.append([start, end])
    return [(float(start), float(end)) for start, end in out]


def _nearest_length_pt(
    dim: DimensionAnnotation,
    segments: list[VectorSegment],
) -> Decimal | None:
    """Pair a written size with a nearby parallel wall, not the nearest line on the page."""
    best: tuple[Decimal, Decimal] | None = None
    dim_x = Decimal(str(dim.x_pt))
    dim_y = Decimal(str(dim.y_pt))
    for seg in segments:
        length = _length_pt(seg)
        if length < _MIN_SEG_PT:
            continue
        horizontal = abs(seg.y1_pt - seg.y2_pt) <= 1
        # A dimension sitting beside a wall is offset on the perpendicular axis.
        if horizontal:
            dist = abs(((Decimal(str(seg.y1_pt)) + Decimal(str(seg.y2_pt))) / 2) - dim_y)
            along = min(seg.x1_pt, seg.x2_pt) - 8 <= float(dim_x) <= max(seg.x1_pt, seg.x2_pt) + 8
        else:
            dist = abs(((Decimal(str(seg.x1_pt)) + Decimal(str(seg.x2_pt))) / 2) - dim_x)
            along = min(seg.y1_pt, seg.y2_pt) - 8 <= float(dim_y) <= max(seg.y1_pt, seg.y2_pt) + 8
        if not along or dist > _MAX_PAIR_DIST_PT:
            continue
        if best is None or dist < best[0]:
            best = (dist, length)
    if best is None:
        return None
    return best[1]


def _length_pt(seg: VectorSegment) -> Decimal:
    dx = Decimal(str(seg.x2_pt)) - Decimal(str(seg.x1_pt))
    dy = Decimal(str(seg.y2_pt)) - Decimal(str(seg.y1_pt))
    return (dx * dx + dy * dy).sqrt()
