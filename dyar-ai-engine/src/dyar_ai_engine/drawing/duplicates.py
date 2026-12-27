"""Avoid counting the same space twice across floor and ceiling drawings."""

from __future__ import annotations

from dyar_ai_engine.drawing.quantities import fill_room_quantities
from dyar_ai_engine.drawing.types import RoomGeom


def assign_area_roles(rooms: list[RoomGeom]) -> list[RoomGeom]:
    """Floor area once per space_key; ceiling area from ceiling pages or once from plan."""
    seen_floor: set[str] = set()
    seen_ceiling: set[str] = set()
    updated: list[RoomGeom] = []
    for room in rooms:
        count_floor = False
        count_ceiling = False
        if room.page_class == "floor_plan" and room.space_key not in seen_floor:
            count_floor = True
            seen_floor.add(room.space_key)
        if room.page_class == "ceiling_plan" and room.space_key not in seen_ceiling:
            count_ceiling = True
            seen_ceiling.add(room.space_key)
        if room.page_class == "floor_plan" and room.space_key not in seen_ceiling:
            # Ceiling unknown until a ceiling page; do not copy floor as ceiling.
            count_ceiling = False
        updated.append(
            fill_room_quantities(room, count_floor=count_floor, count_ceiling=count_ceiling)
        )
    return updated
