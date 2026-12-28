"""Room, wall, and opening reconstruction from vector segments."""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal

from shapely.geometry import LineString
from shapely.ops import polygonize, unary_union

from dyar_ai_engine.drawing.symbols import SUPPORTED_FURNITURE, SUPPORTED_LIGHTING
from dyar_ai_engine.drawing.types import (
    OpeningGeom,
    PageClass,
    Point2,
    RoomGeom,
    ScaleResult,
    TextSpan,
    VectorSegment,
    WallGeom,
)

_SNAP = 1.0


def reconstruct_rooms(
    *,
    page_index: int,
    page_class: PageClass,
    segments: list[VectorSegment],
    spans: list[TextSpan],
    scale: ScaleResult,
    height_m: Decimal | None,
    opening_labels: list[tuple[str, Decimal, Decimal | None, TextSpan]],
) -> list[RoomGeom]:
    snapped = [_snap_seg(seg) for seg in segments]
    interior = _has_interior_lines(snapped)
    if not scale.complete:
        scale = ScaleResult(
            meters_per_point=None,
            source=scale.source,
            conflicts=list(scale.conflicts),
            complete=False,
        )
    poly = _polygonize_rooms(
        page_index=page_index,
        page_class=page_class,
        segments=snapped,
        spans=spans,
        scale=scale,
        height_m=height_m,
    )
    poly = _reject_page_frames(poly, snapped)
    if interior and poly:
        return poly
    rooms = _axis_aligned_rooms(
        page_index=page_index,
        page_class=page_class,
        segments=snapped,
        spans=spans,
        scale=scale,
        height_m=height_m,
        opening_labels=opening_labels,
    )
    if rooms and not interior:
        return rooms
    return poly


def _has_interior_lines(segments: list[VectorSegment]) -> bool:
    xs = {round(min(seg.x1_pt, seg.x2_pt), 1) for seg in segments} | {
        round(max(seg.x1_pt, seg.x2_pt), 1) for seg in segments
    }
    ys = {round(min(seg.y1_pt, seg.y2_pt), 1) for seg in segments} | {
        round(max(seg.y1_pt, seg.y2_pt), 1) for seg in segments
    }
    return len(xs) > 2 and len(ys) > 2


def _reject_page_frames(rooms: list[RoomGeom], segments: list[VectorSegment]) -> list[RoomGeom]:
    if not rooms or not segments:
        return rooms
    min_x = min(min(seg.x1_pt, seg.x2_pt) for seg in segments)
    max_x = max(max(seg.x1_pt, seg.x2_pt) for seg in segments)
    min_y = min(min(seg.y1_pt, seg.y2_pt) for seg in segments)
    max_y = max(max(seg.y1_pt, seg.y2_pt) for seg in segments)
    page_area = max((max_x - min_x) * (max_y - min_y), 1.0)
    kept: list[RoomGeom] = []
    for room in rooms:
        evidence = " ".join(room.source_evidence)
        if "bbox_pt=" in evidence:
            kept.append(room)
            continue
        if not room.polygon_m:
            if "shapely" in evidence:
                kept.append(room)
            continue
        xs = [float(pt.x) for pt in room.polygon_m]
        ys = [float(pt.y) for pt in room.polygon_m]
        area = max((max(xs) - min(xs)) * (max(ys) - min(ys)), 0.0)
        if area / page_area > 0.9:
            continue
        kept.append(room)
    return kept


def _snap_seg(seg: VectorSegment) -> VectorSegment:
    return VectorSegment(
        x1_pt=_snap(seg.x1_pt),
        y1_pt=_snap(seg.y1_pt),
        x2_pt=_snap(seg.x2_pt),
        y2_pt=_snap(seg.y2_pt),
        source=seg.source,
    )


def _snap(value: float) -> float:
    return round(value / _SNAP) * _SNAP


def _axis_aligned_rooms(
    *,
    page_index: int,
    page_class: PageClass,
    segments: list[VectorSegment],
    spans: list[TextSpan],
    scale: ScaleResult,
    height_m: Decimal | None,
    opening_labels: list[tuple[str, Decimal, Decimal | None, TextSpan]],
) -> list[RoomGeom]:
    horizontals: dict[float, list[tuple[float, float]]] = defaultdict(list)
    verticals: dict[float, list[tuple[float, float]]] = defaultdict(list)
    for seg in segments:
        if abs(seg.y1_pt - seg.y2_pt) <= _SNAP and abs(seg.x1_pt - seg.x2_pt) > _SNAP:
            lo, hi = sorted((seg.x1_pt, seg.x2_pt))
            horizontals[seg.y1_pt].append((lo, hi))
        elif abs(seg.x1_pt - seg.x2_pt) <= _SNAP and abs(seg.y1_pt - seg.y2_pt) > _SNAP:
            lo, hi = sorted((seg.y1_pt, seg.y2_pt))
            verticals[seg.x1_pt].append((lo, hi))
    if len(horizontals) < 2 or len(verticals) < 2:
        return []
    ys = sorted(horizontals)
    xs = sorted(verticals)
    y0, y1 = ys[0], ys[-1]
    x0, x1 = xs[0], xs[-1]
    if x1 - x0 < 8 or y1 - y0 < 8:
        return []
    name = _room_name(spans, (x0 + x1) / 2, (y0 + y1) / 2)
    space = _space_key(name)
    mpp = scale.meters_per_point
    polygon: list[Point2] = []
    if mpp is not None:
        polygon = [
            Point2(x=_pt_to_m(x0, x0, mpp, origin=x0), y=_pt_to_m(y0, y0, mpp, origin=y0)),
            Point2(x=_pt_to_m(x1, x0, mpp, origin=x0), y=_pt_to_m(y0, y0, mpp, origin=y0)),
            Point2(x=_pt_to_m(x1, x0, mpp, origin=x0), y=_pt_to_m(y1, y0, mpp, origin=y0)),
            Point2(x=_pt_to_m(x0, x0, mpp, origin=x0), y=_pt_to_m(y1, y0, mpp, origin=y0)),
        ]
    walls = _walls_from_box(x0, y0, x1, y1, mpp, height_m)
    openings = _openings_from_gaps(
        x0,
        y0,
        x1,
        y1,
        horizontals,
        verticals,
        mpp,
        opening_labels,
        walls,
    )
    evidence = [
        f"page={page_index}",
        f"bbox_pt=({x0},{y0})-({x1},{y1})",
        f"scale_source={scale.source}",
    ]
    return [
        RoomGeom(
            room_id=f"room-p{page_index}-{space}",
            name=name,
            space_key=space,
            page_index=page_index,
            page_class=page_class,
            polygon_m=polygon,
            wall_thickness_m=None,
            elevation_m=None,
            walls=walls,
            openings=openings,
            source_evidence=evidence,
        )
    ]


def _walls_from_box(
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    mpp: Decimal | None,
    height_m: Decimal | None,
) -> list[WallGeom]:
    sides = (
        ("south", x0, y0, x1, y0),
        ("east", x1, y0, x1, y1),
        ("north", x1, y1, x0, y1),
        ("west", x0, y1, x0, y0),
    )
    walls: list[WallGeom] = []
    for name, xa, ya, xb, yb in sides:
        length = None
        area = None
        start = end = None
        if mpp is not None:
            length = _seg_len_m(xa, ya, xb, yb, mpp)
            start = Point2(x=_rel(xa, x0, mpp), y=_rel(ya, y0, mpp))
            end = Point2(x=_rel(xb, x0, mpp), y=_rel(yb, y0, mpp))
            if height_m is not None and length is not None:
                area = length * height_m
        walls.append(
            WallGeom(
                wall_id=f"wall-{name}",
                length_m=length,
                thickness_m=None,
                height_m=height_m,
                area_m2=area,
                start=start,
                end=end,
                evidence=f"axis-aligned {name} wall from vectors",
            )
        )
    return walls


def _openings_from_gaps(
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    horizontals: dict[float, list[tuple[float, float]]],
    verticals: dict[float, list[tuple[float, float]]],
    mpp: Decimal | None,
    labels: list[tuple[str, Decimal, Decimal | None, TextSpan]],
    walls: list[WallGeom],
) -> list[OpeningGeom]:
    gaps: list[tuple[str, float, float, float, float]] = []
    gaps.extend(_gaps_on_line(horizontals.get(y0, []), x0, x1, "south", y0, horizontal=True))
    gaps.extend(_gaps_on_line(horizontals.get(y1, []), x0, x1, "north", y1, horizontal=True))
    gaps.extend(_gaps_on_line(verticals.get(x0, []), y0, y1, "west", x0, horizontal=False))
    gaps.extend(_gaps_on_line(verticals.get(x1, []), y0, y1, "east", x1, horizontal=False))
    openings: list[OpeningGeom] = []
    for index, (side, a, b, gx, gy) in enumerate(gaps):
        kind, width_label, height_label = _match_label(labels, gx, gy)
        width = None
        if mpp is not None:
            width = (Decimal(str(b)) - Decimal(str(a))) * mpp
        if width_label is not None:
            width = width_label
        wall_id = f"wall-{side}"
        area = None
        if width is not None and height_label is not None:
            area = width * height_label
        openings.append(
            OpeningGeom(
                opening_id=f"op-{side}-{index}",
                kind=kind,
                width_m=width,
                height_m=height_label,
                area_m2=area,
                wall_id=wall_id,
                evidence=f"gap on {side} wall",
            )
        )
        _ = walls
    return openings


def _gaps_on_line(
    pieces: list[tuple[float, float]],
    lo: float,
    hi: float,
    side: str,
    const: float,
    *,
    horizontal: bool,
) -> list[tuple[str, float, float, float, float]]:
    if not pieces:
        return []
    ordered = sorted(pieces)
    merged: list[tuple[float, float]] = [ordered[0]]
    for start, end in ordered[1:]:
        last_s, last_e = merged[-1]
        if start <= last_e + _SNAP:
            merged[-1] = (last_s, max(last_e, end))
        else:
            merged.append((start, end))
    gaps: list[tuple[str, float, float, float, float]] = []
    cursor = lo
    for start, end in merged:
        if start - cursor > 4:
            mid = (cursor + start) / 2
            gx, gy = (mid, const) if horizontal else (const, mid)
            gaps.append((side, cursor, start, gx, gy))
        cursor = max(cursor, end)
    if hi - cursor > 4:
        mid = (cursor + hi) / 2
        gx, gy = (mid, const) if horizontal else (const, mid)
        gaps.append((side, cursor, hi, gx, gy))
    return gaps


def _match_label(
    labels: list[tuple[str, Decimal, Decimal | None, TextSpan]],
    x_pt: float,
    y_pt: float,
) -> tuple[str, Decimal | None, Decimal | None]:
    if not labels:
        return "unknown", None, None
    best = min(
        labels,
        key=lambda item: (item[3].x_pt - x_pt) ** 2 + (item[3].y_pt - y_pt) ** 2,
    )
    return best[0], best[1], best[2]


def _polygonize_rooms(
    *,
    page_index: int,
    page_class: PageClass,
    segments: list[VectorSegment],
    spans: list[TextSpan],
    scale: ScaleResult,
    height_m: Decimal | None,
) -> list[RoomGeom]:
    lines = [
        LineString([(seg.x1_pt, seg.y1_pt), (seg.x2_pt, seg.y2_pt)])
        for seg in segments
        if (seg.x1_pt, seg.y1_pt) != (seg.x2_pt, seg.y2_pt)
    ]
    if not lines:
        return []
    merged = unary_union(lines)
    polygons = list(polygonize(merged))
    rooms: list[RoomGeom] = []
    mpp = scale.meters_per_point
    for index, poly in enumerate(polygons):
        if poly.area < 200:
            continue
        cx, cy = poly.centroid.x, poly.centroid.y
        name = _room_name(spans, cx, cy)
        coords = list(poly.exterior.coords)
        polygon_m: list[Point2] = []
        if mpp is not None:
            origin_x, origin_y = coords[0][0], coords[0][1]
            polygon_m = [
                Point2(x=_rel(x, origin_x, mpp), y=_rel(y, origin_y, mpp)) for x, y in coords[:-1]
            ]
        rooms.append(
            RoomGeom(
                room_id=f"room-p{page_index}-{index}",
                name=name,
                space_key=_space_key(name),
                page_index=page_index,
                page_class=page_class,
                polygon_m=polygon_m,
                walls=[],
                openings=[],
                source_evidence=[f"shapely polygonize page={page_index}"],
            )
        )
        _ = height_m
    if len(rooms) > 40:
        return []
    return rooms


def _room_name(spans: list[TextSpan], x_pt: float, y_pt: float) -> str:
    skip = (
        "m",
        "plan",
        "floor",
        "ceiling",
        "synthetic",
        "door",
        "window",
        "h=",
        *SUPPORTED_FURNITURE,
        *SUPPORTED_LIGHTING,
    )
    named = [
        span
        for span in spans
        if span.text.strip()
        and not any(token in span.text.casefold() for token in skip)
        and not any(ch.isdigit() for ch in span.text)
    ]
    if not named:
        return "unnamed"
    best = min(named, key=lambda span: (span.x_pt - x_pt) ** 2 + (span.y_pt - y_pt) ** 2)
    return best.text.strip()


def _space_key(name: str) -> str:
    return " ".join(name.casefold().split()) or "unnamed"


def _pt_to_m(value: float, _origin: float, mpp: Decimal, *, origin: float) -> Decimal:
    return (Decimal(str(value)) - Decimal(str(origin))) * mpp


def _rel(value: float, origin: float, mpp: Decimal) -> Decimal:
    return (Decimal(str(value)) - Decimal(str(origin))) * mpp


def _seg_len_m(x1: float, y1: float, x2: float, y2: float, mpp: Decimal) -> Decimal:
    dx = Decimal(str(x2)) - Decimal(str(x1))
    dy = Decimal(str(y2)) - Decimal(str(y1))
    return (dx * dx + dy * dy).sqrt() * mpp
