"""Room, wall, and opening reconstruction from vector segments."""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal

from shapely.geometry import LineString
from shapely.ops import polygonize, unary_union

from dyar_ai_engine.drawing.filters import plausible_room_shape, polygon_metrics
from dyar_ai_engine.drawing.scale import _merged_wall_segments
from dyar_ai_engine.drawing.symbols import SUPPORTED_FURNITURE, SUPPORTED_LIGHTING
from dyar_ai_engine.drawing.types import (
    DimensionAnnotation,
    OpeningGeom,
    PageClass,
    Point2,
    RoomGeom,
    ScaleResult,
    TextSpan,
    VectorSegment,
    WallGeom,
)
from dyar_ai_engine.drawing.written import room_kind

_SNAP = 1.0
_MAX_POLYGONIZE_SEGS = 400
_MIN_POLY_SEG_PT = 12.0
_MAX_GRID_LINES = 30
_DENSE_SEGMENTS = 600


def reconstruct_rooms(
    *,
    page_index: int,
    page_class: PageClass,
    segments: list[VectorSegment],
    spans: list[TextSpan],
    scale: ScaleResult,
    height_m: Decimal | None,
    opening_labels: list[tuple[str, Decimal, Decimal | None, TextSpan]],
    cad_dimensions: list[DimensionAnnotation] | None = None,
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
    plan_class: PageClass = "floor_plan" if page_class in {"other", "furniture"} else page_class
    labels = [span for span in spans if room_kind(span.text)]
    written = _written_rooms(
        page_index=page_index,
        page_class=plan_class,
        spans=spans,
        dimensions=cad_dimensions or [],
        height_m=height_m,
    )
    vectors_unusable = (not scale.complete) or len(snapped) > _DENSE_SEGMENTS
    if written and len(written) >= max(len(labels), 1) and vectors_unusable:
        return written
    grid = _grid_rooms(
        page_index=page_index,
        page_class=plan_class,
        segments=snapped,
        spans=spans,
        scale=scale,
        height_m=height_m,
        opening_labels=opening_labels,
    )
    if _labelled_rooms(grid):
        return grid
    if len(snapped) > _DENSE_SEGMENTS:
        return written
    poly = _polygonize_rooms(
        page_index=page_index,
        page_class=plan_class,
        segments=snapped,
        spans=spans,
        scale=scale,
        height_m=height_m,
    )
    poly = _reject_page_frames(poly, snapped)
    poly = [room for room in poly if room.polygon_m]
    if _labelled_rooms(poly):
        return poly
    axis = _axis_aligned_rooms(
        page_index=page_index,
        page_class=plan_class,
        segments=snapped,
        spans=spans,
        scale=scale,
        height_m=height_m,
        opening_labels=opening_labels,
    )
    axis = _reject_page_frames(axis, snapped)
    if _labelled_rooms(axis):
        return axis
    if written and len(written) >= max(len(labels), 1):
        return written
    if interior:
        return written
    return axis or written or poly or grid


def _labelled_rooms(rooms: list[RoomGeom] | None) -> list[RoomGeom]:
    """Rooms with a recoverable name. Unnamed polygons are not a measured takeoff."""
    if not rooms:
        return []
    return [room for room in rooms if room.name and room.name != "unnamed"]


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
        if "bbox_pt=" in evidence or "written_length_width" in evidence:
            kept.append(room)
            continue
        if not room.polygon_m:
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
    inside = [
        span
        for span in spans
        if room_kind(span.text) and x0 < span.x_pt < x1 and y0 < span.y_pt < y1
    ]
    if not inside:
        return []
    name = room_kind(inside[0].text) or _room_name(spans, (x0 + x1) / 2, (y0 + y1) / 2)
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
    usable = _polygonize_segments(segments)
    if not usable or len(usable) > _MAX_POLYGONIZE_SEGS:
        return []
    lines = [
        LineString([(seg.x1_pt, seg.y1_pt), (seg.x2_pt, seg.y2_pt)])
        for seg in usable
        if (seg.x1_pt, seg.y1_pt) != (seg.x2_pt, seg.y2_pt)
    ]
    if not lines:
        return []
    merged = unary_union(lines)
    polygons = list(polygonize(merged))
    rooms: list[RoomGeom] = []
    mpp = scale.meters_per_point
    for index, poly in enumerate(polygons):
        coords = list(poly.exterior.coords)
        area_pt2, peri_pt, width_pt, height_pt = polygon_metrics(coords)
        page_area = None
        if segments:
            min_x = min(min(seg.x1_pt, seg.x2_pt) for seg in segments)
            max_x = max(max(seg.x1_pt, seg.x2_pt) for seg in segments)
            min_y = min(min(seg.y1_pt, seg.y2_pt) for seg in segments)
            max_y = max(max(seg.y1_pt, seg.y2_pt) for seg in segments)
            page_area = max((max_x - min_x) * (max_y - min_y), 1.0)
        if not plausible_room_shape(
            area_pt2=area_pt2,
            perimeter_pt=peri_pt,
            width_pt=width_pt,
            height_pt=height_pt,
            page_area_pt2=page_area,
        ):
            continue
        cx, cy = poly.centroid.x, poly.centroid.y
        name = _room_name(spans, cx, cy)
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


def _polygonize_segments(segments: list[VectorSegment]) -> list[VectorSegment]:
    """Keep wall-length fragments. Dense CAD hatch must not hang polygonize."""
    merged = _merged_wall_segments(segments)
    kept = [seg for seg in merged if _seg_len_pt(seg) >= _MIN_POLY_SEG_PT]
    if len(kept) > _MAX_POLYGONIZE_SEGS:
        kept = sorted(kept, key=_seg_len_pt, reverse=True)[:_MAX_POLYGONIZE_SEGS]
    return kept


def _seg_len_pt(seg: VectorSegment) -> float:
    return ((seg.x2_pt - seg.x1_pt) ** 2 + (seg.y2_pt - seg.y1_pt) ** 2) ** 0.5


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


def _written_rooms(
    *,
    page_index: int,
    page_class: PageClass,
    spans: list[TextSpan],
    dimensions: list[DimensionAnnotation],
    height_m: Decimal | None,
) -> list[RoomGeom]:
    """A labelled room with two nearby written sizes. Unpaired sizes stay unknown."""
    if not dimensions:
        return []
    if page_class in {"other", "furniture"}:
        page_class = "floor_plan"
    rooms: list[RoomGeom] = []
    used: set[int] = set()
    labels = [span for span in spans if room_kind(span.text)]
    for index, label in enumerate(labels):
        pair = _nearby_sizes(label, dimensions, used)
        if pair is None:
            continue
        width, depth, left_i, right_i = pair
        used.update((left_i, right_i))
        kind = room_kind(label.text) or "unnamed"
        space = f"{kind}-{index + 1}"
        polygon = [
            Point2(x=Decimal("0"), y=Decimal("0")),
            Point2(x=width, y=Decimal("0")),
            Point2(x=width, y=depth),
            Point2(x=Decimal("0"), y=depth),
        ]
        walls = _walls_from_sizes(width, depth, height_m)
        rooms.append(
            RoomGeom(
                room_id=f"room-p{page_index}-{space}",
                name=kind,
                space_key=space,
                page_index=page_index,
                page_class=page_class,
                polygon_m=polygon,
                walls=walls,
                openings=[],
                source_evidence=[
                    f"page={page_index}",
                    "written_length_width",
                    f"label={label.text.strip()}",
                    f"sizes={width}x{depth}",
                ],
            )
        )
    return rooms


def _nearby_sizes(
    label: TextSpan,
    dimensions: list[DimensionAnnotation],
    used: set[int],
    *,
    radius: float = 220,
) -> tuple[Decimal, Decimal, int, int] | None:
    hits: list[tuple[float, Decimal, int]] = []
    for index, dim in enumerate(dimensions):
        if index in used:
            continue
        if dim.value_m < Decimal("0.60") or dim.value_m > Decimal("20"):
            continue
        dx = dim.x_pt - label.x_pt
        dy = dim.y_pt - label.y_pt
        dist = (dx * dx + dy * dy) ** 0.5
        if dist <= radius:
            hits.append((dist, dim.value_m, index))
    hits.sort()
    unique: list[tuple[Decimal, int]] = []
    seen: set[Decimal] = set()
    for _dist, value, index in hits:
        if value in seen:
            continue
        seen.add(value)
        unique.append((value, index))
        if len(unique) == 2:
            return unique[0][0], unique[1][0], unique[0][1], unique[1][1]
    if len(hits) >= 2 and hits[0][2] != hits[1][2]:
        return hits[0][1], hits[1][1], hits[0][2], hits[1][2]
    return None


def _walls_from_sizes(width: Decimal, depth: Decimal, height_m: Decimal | None) -> list[WallGeom]:
    sides = (("south", width), ("east", depth), ("north", width), ("west", depth))
    walls: list[WallGeom] = []
    for name, length in sides:
        area = length * height_m if height_m is not None else None
        walls.append(
            WallGeom(
                wall_id=f"wall-{name}",
                length_m=length,
                thickness_m=None,
                height_m=height_m,
                area_m2=area,
                evidence="written length and width at a room label",
            )
        )
    return walls


def _grid_rooms(
    *,
    page_index: int,
    page_class: PageClass,
    segments: list[VectorSegment],
    spans: list[TextSpan],
    scale: ScaleResult,
    height_m: Decimal | None,
    opening_labels: list[tuple[str, Decimal, Decimal | None, TextSpan]],
) -> list[RoomGeom]:
    """Closed axis-aligned cells that contain a room label. Needs a complete scale."""
    if not scale.complete or scale.meters_per_point is None:
        return []
    horizontals: dict[float, list[tuple[float, float]]] = defaultdict(list)
    verticals: dict[float, list[tuple[float, float]]] = defaultdict(list)
    for seg in segments:
        if abs(seg.y1_pt - seg.y2_pt) <= _SNAP and abs(seg.x1_pt - seg.x2_pt) > 8:
            lo, hi = sorted((seg.x1_pt, seg.x2_pt))
            horizontals[round(seg.y1_pt, 0)].append((lo, hi))
        elif abs(seg.x1_pt - seg.x2_pt) <= _SNAP and abs(seg.y1_pt - seg.y2_pt) > 8:
            lo, hi = sorted((seg.y1_pt, seg.y2_pt))
            verticals[round(seg.x1_pt, 0)].append((lo, hi))
    ys = sorted(horizontals)
    xs = sorted(verticals)
    if len(xs) < 2 or len(ys) < 2:
        return []
    if len(xs) > _MAX_GRID_LINES or len(ys) > _MAX_GRID_LINES:
        return []
    labels = [span for span in spans if room_kind(span.text)]
    if not labels:
        return []
    mpp = scale.meters_per_point
    rooms: list[RoomGeom] = []
    page_area = max((max(xs) - min(xs)) * (max(ys) - min(ys)), 1.0)
    for y0, y1 in zip(ys, ys[1:], strict=False):
        for x0, x1 in zip(xs, xs[1:], strict=False):
            if not _cell_closed(x0, y0, x1, y1, horizontals, verticals):
                continue
            width_pt, height_pt = x1 - x0, y1 - y0
            area_pt2 = width_pt * height_pt
            peri_pt = 2 * (width_pt + height_pt)
            if not plausible_room_shape(
                area_pt2=area_pt2,
                perimeter_pt=peri_pt,
                width_pt=width_pt,
                height_pt=height_pt,
                page_area_pt2=page_area,
            ):
                continue
            inside = [span for span in labels if x0 < span.x_pt < x1 and y0 < span.y_pt < y1]
            if not inside:
                continue
            name = room_kind(inside[0].text) or _room_name(spans, (x0 + x1) / 2, (y0 + y1) / 2)
            space = f"{_space_key(name)}-{len(rooms) + 1}"
            polygon = [
                Point2(x=_rel(x0, x0, mpp), y=_rel(y0, y0, mpp)),
                Point2(x=_rel(x1, x0, mpp), y=_rel(y0, y0, mpp)),
                Point2(x=_rel(x1, x0, mpp), y=_rel(y1, y0, mpp)),
                Point2(x=_rel(x0, x0, mpp), y=_rel(y1, y0, mpp)),
            ]
            walls = _walls_from_box(x0, y0, x1, y1, mpp, height_m)
            openings = _openings_from_gaps(
                x0, y0, x1, y1, horizontals, verticals, mpp, opening_labels, walls
            )
            rooms.append(
                RoomGeom(
                    room_id=f"room-p{page_index}-{space}",
                    name=name,
                    space_key=space,
                    page_index=page_index,
                    page_class=page_class,
                    polygon_m=polygon,
                    walls=walls,
                    openings=openings,
                    source_evidence=[
                        f"page={page_index}",
                        f"grid_pt=({x0},{y0})-({x1},{y1})",
                        f"scale_source={scale.source}",
                    ],
                )
            )
    return rooms


def _cell_closed(
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    horizontals: dict[float, list[tuple[float, float]]],
    verticals: dict[float, list[tuple[float, float]]],
) -> bool:
    return (
        _covers(horizontals.get(y0, []), x0, x1)
        and _covers(horizontals.get(y1, []), x0, x1)
        and _covers(verticals.get(x0, []), y0, y1)
        and _covers(verticals.get(x1, []), y0, y1)
    )


def _covers(spans: list[tuple[float, float]], lo: float, hi: float, *, slop: float = 6) -> bool:
    covered = 0.0
    span = max(hi - lo, 1.0)
    for start, end in spans:
        overlap = min(end, hi) - max(start, lo)
        if overlap > 0:
            covered += overlap
    return covered / span >= 0.6 or covered >= span - slop
