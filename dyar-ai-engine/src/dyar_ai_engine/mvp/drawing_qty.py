"""Drawing quantities for prediction. Missing stays missing; the median is the fallback."""

from __future__ import annotations

import tempfile
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

from dyar_ai_engine.drawing.engine import extract_drawing
from dyar_ai_engine.drawing.written import extract_written
from dyar_ai_engine.mvp.retrieve import HistoricalItem

FLOOR_FAMILIES = {"ceramic_tile", "porcelain_tile", "marble", "parquet"}
CEILING_FAMILIES = {"gypsum_ceiling", "gypsum_board"}
WALL_FAMILIES = {"paint", "paint_plastic", "paint_oil", "plaster"}
COUNT_UNITS = {"pcs", "no", "each", "item"}
LENGTH_UNITS = {"lm", "m"}


@dataclass
class DrawingFeatures:
    rooms: list[str] = field(default_factory=list)
    dimension_count: int = 0
    written_unit: str | None = None
    floor_area_m2: Decimal | None = None
    ceiling_area_m2: Decimal | None = None
    wall_area_m2: Decimal | None = None
    perimeter_m: Decimal | None = None
    door_count: int | None = None
    window_count: int | None = None
    notes: list[str] = field(default_factory=list)
    coverage: dict[str, bool] = field(default_factory=dict)


def read_drawing_features(path: Path, *, engineering: bool = True) -> DrawingFeatures:
    """Read written dimensions and measured engineering quantities. Never invent an area."""
    features = DrawingFeatures()
    try:
        written = extract_written(path)
    except Exception:
        features.notes.append("written-unreadable")
        written = None
    if written is not None:
        features.rooms = list(written.rooms)
        features.dimension_count = written.dimension_count
        features.written_unit = written.unit
        features.notes.extend(written.notes)
        if written.labelled_areas:
            features.notes.append("labelled-areas-unread-as-quantity")
    if not engineering:
        return features
    try:
        with tempfile.TemporaryDirectory() as tmp:
            drawing = extract_drawing(
                path,
                drawing_id=path.stem,
                artifact_root=Path(tmp),
                marker="UNREVIEWED",
                review_status="unreviewed",
                write_overlay_image=False,
                max_pages=16,
            )
    except Exception:
        features.notes.append("engineering-unreadable")
        return features
    if drawing.conflicts:
        features.notes.append("engineering-conflicts")
    features.floor_area_m2 = _room_total(drawing, "floor_area_m2", page_class="floor_plan")
    features.ceiling_area_m2 = _room_total(drawing, "ceiling_area_m2", page_class="ceiling_plan")
    features.wall_area_m2 = _wall_total(drawing)
    features.perimeter_m = _room_total(drawing, "perimeter_m", page_class="floor_plan")
    features.door_count = _opening_count(drawing, "door")
    features.window_count = _opening_count(drawing, "window")
    features.coverage = {
        "floor_area": features.floor_area_m2 is not None,
        "ceiling_area": features.ceiling_area_m2 is not None,
        "wall_area": features.wall_area_m2 is not None,
        "perimeter": features.perimeter_m is not None,
        "doors": features.door_count is not None,
        "windows": features.window_count is not None,
    }
    return features


def quantity_from_drawing(
    item: HistoricalItem, features: DrawingFeatures
) -> tuple[Decimal, str] | None:
    """Return a drawing quantity only when a validated rule can compute it."""
    unit = item.unit
    family = item.family
    if unit == "m2" and family in FLOOR_FAMILIES and features.floor_area_m2 is not None:
        return features.floor_area_m2, "drawing_floor_area"
    if unit == "m2" and family in CEILING_FAMILIES and features.ceiling_area_m2 is not None:
        return features.ceiling_area_m2, "drawing_ceiling_area"
    if unit == "m2" and family in WALL_FAMILIES and features.wall_area_m2 is not None:
        return features.wall_area_m2, "drawing_wall_area"
    if unit in LENGTH_UNITS and family == "skirting" and features.perimeter_m is not None:
        return features.perimeter_m, "drawing_perimeter"
    if unit in COUNT_UNITS and family == "door" and features.door_count:
        return Decimal(features.door_count), "drawing_door_count"
    if unit in COUNT_UNITS and family == "window" and features.window_count:
        return Decimal(features.window_count), "drawing_window_count"
    return None


def _room_total(drawing, attr: str, *, page_class: str) -> Decimal | None:
    """Sum one complete page. Mixing incomplete later pages must not void a measured sheet."""
    by_page: dict[int, list] = {}
    for room in drawing.rooms:
        role = room.page_class
        if page_class == "floor_plan" and role in {"other", "furniture"}:
            role = "floor_plan"
        if role != page_class or not room.polygon_m:
            continue
        by_page.setdefault(room.page_index, []).append(room)
    best: list | None = None
    best_n = -1
    for rooms in by_page.values():
        labelled = [room for room in rooms if room.name and room.name != "unnamed"]
        if not labelled:
            continue
        if any(getattr(room, attr) is None for room in labelled):
            continue
        measured = [getattr(room, attr) for room in labelled if getattr(room, attr) is not None]
        if len(measured) > best_n:
            best_n = len(measured)
            best = measured
    if not best:
        return None
    return sum(best, Decimal("0"))


def _wall_total(drawing) -> Decimal | None:
    total = Decimal("0")
    found = False
    for room in drawing.rooms:
        if room.page_class != "floor_plan" or not room.walls:
            continue
        areas = [wall.area_m2 for wall in room.walls]
        if any(area is None for area in areas):
            return None
        total += sum(areas, Decimal("0"))
        found = True
    return total if found else None


def _opening_count(drawing, kind: str) -> int | None:
    openings = [
        opening for room in drawing.rooms for opening in room.openings if opening.kind == kind
    ]
    if not openings:
        return None
    if any(opening.width_m is None for opening in openings):
        return None
    return len(openings)
