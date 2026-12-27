"""Deterministic geometry helpers. No invented heights or thicknesses."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.drawing.quantities import perimeter, shoelace_area
from dyar_ai_engine.quantity.types import OpeningInput, Point, RoomInput, WallInput


def polygon_area(points: list[Point]) -> Decimal | None:
    coords: list[tuple[Decimal, Decimal]] = []
    for point in points:
        if point.x is None or point.y is None:
            return None
        coords.append((point.x, point.y))
    return shoelace_area(coords)


def polygon_perimeter(points: list[Point]) -> Decimal | None:
    coords: list[tuple[Decimal, Decimal]] = []
    for point in points:
        if point.x is None or point.y is None:
            return None
        coords.append((point.x, point.y))
    return perimeter(coords)


def wall_gross_area(wall: WallInput) -> Decimal | None:
    if wall.length_m is None or wall.height_m is None:
        return None
    return wall.length_m * wall.height_m


def wall_volume(wall: WallInput) -> Decimal | None:
    if wall.length_m is None or wall.height_m is None or wall.thickness_m is None:
        return None
    return wall.length_m * wall.height_m * wall.thickness_m


def opening_area(opening: OpeningInput) -> Decimal | None:
    if opening.width_m is None or opening.height_m is None:
        return None
    return opening.width_m * opening.height_m


def openings_on_wall(room: RoomInput, wall_id: str) -> list[OpeningInput]:
    return [item for item in room.openings if item.wall_id == wall_id]


def net_wall_area(room: RoomInput, wall: WallInput, *, deduct: bool) -> Decimal | None:
    gross = wall_gross_area(wall)
    if gross is None:
        return None
    if not deduct:
        return gross
    deducted = Decimal("0")
    for opening in openings_on_wall(room, wall.wall_id):
        area = opening_area(opening)
        if area is None:
            return None
        deducted += area
    return gross - deducted
