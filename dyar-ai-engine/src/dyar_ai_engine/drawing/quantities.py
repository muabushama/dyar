"""Measured quantities only. Missing height/scale stays missing."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.drawing.types import QuantityDraft, RoomGeom
from dyar_ai_engine.provenance import ObservationKind


def shoelace_area(points: list[tuple[Decimal, Decimal]]) -> Decimal | None:
    if len(points) < 3:
        return None
    total = Decimal("0")
    for index, (x1, y1) in enumerate(points):
        x2, y2 = points[(index + 1) % len(points)]
        total += x1 * y2 - x2 * y1
    area = abs(total) / Decimal("2")
    return area.quantize(Decimal("0.01"))


def perimeter(points: list[tuple[Decimal, Decimal]]) -> Decimal | None:
    if len(points) < 2:
        return None
    total = Decimal("0")
    for index, (x1, y1) in enumerate(points):
        x2, y2 = points[(index + 1) % len(points)]
        dx = x2 - x1
        dy = y2 - y1
        total += (dx * dx + dy * dy).sqrt()
    return total.quantize(Decimal("0.01"))


def fill_room_quantities(room: RoomGeom, *, count_floor: bool, count_ceiling: bool) -> RoomGeom:
    points = [(pt.x, pt.y) for pt in room.polygon_m]
    area = shoelace_area(points)
    peri = perimeter(points)
    room.floor_area_m2 = area if count_floor else None
    room.ceiling_area_m2 = area if count_ceiling else None
    room.perimeter_m = peri if count_floor or count_ceiling else peri
    if room.walls and all(wall.length_m is not None for wall in room.walls):
        room.perimeter_m = sum((wall.length_m for wall in room.walls), Decimal("0")).quantize(
            Decimal("0.01")
        )
    return room


def drafts_from_rooms(rooms: list[RoomGeom]) -> list[QuantityDraft]:
    drafts: list[QuantityDraft] = []
    for room in rooms:
        drafts.extend(_room_drafts(room))
    return drafts


def _room_drafts(room: RoomGeom) -> list[QuantityDraft]:
    items: list[QuantityDraft] = []
    items.append(
        _draft("floor_area", "m2", room.floor_area_m2, room, "closed polygon × calibrated scale")
    )
    items.append(
        _draft(
            "ceiling_area",
            "m2",
            room.ceiling_area_m2,
            room,
            "ceiling page or same-space ceiling assignment",
        )
    )
    items.append(_draft("perimeter", "m", room.perimeter_m, room, "sum of reconstructed walls"))
    wall_lengths = [wall.length_m for wall in room.walls if wall.length_m is not None]
    if wall_lengths:
        items.append(
            _draft(
                "wall_length_total",
                "m",
                sum(wall_lengths, Decimal("0")).quantize(Decimal("0.01")),
                room,
                "vector wall segments",
            )
        )
    wall_areas = [wall.area_m2 for wall in room.walls]
    if wall_areas and all(area is not None for area in wall_areas):
        items.append(
            _draft(
                "wall_area_gross",
                "m2",
                sum(wall_areas, Decimal("0")).quantize(Decimal("0.01")),  # type: ignore[arg-type]
                room,
                "wall length × annotated height",
            )
        )
    else:
        items.append(_draft("wall_area_gross", "m2", None, room, "height missing; not invented"))
    opening_areas = [item.area_m2 for item in room.openings]
    if opening_areas and all(area is not None for area in opening_areas):
        items.append(
            _draft(
                "opening_area_total",
                "m2",
                sum(opening_areas, Decimal("0")).quantize(Decimal("0.01")),  # type: ignore[arg-type]
                room,
                "opening width × height when both annotated",
            )
        )
    else:
        items.append(
            _draft(
                "opening_area_total",
                "m2",
                None,
                room,
                "opening height missing; area not invented",
            )
        )
    for opening in room.openings:
        items.append(
            _draft(
                f"{opening.kind}_width",
                "m",
                opening.width_m,
                room,
                opening.evidence,
            )
        )
    return items


def _draft(
    name: str,
    unit: str,
    value: Decimal | None,
    room: RoomGeom,
    basis: str,
) -> QuantityDraft:
    return QuantityDraft(
        name=name,
        unit=unit,
        value=value,
        kind=ObservationKind.MEASURED,
        basis=basis,
        space_key=room.space_key,
    )
