"""Measure engine quantity rules against published external takeoffs. No tuning."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path
from typing import Any

from dyar_ai_engine.drawing.quantities import shoelace_area
from dyar_ai_engine.external.ifc_quantities import read_spaces, read_walls
from dyar_ai_engine.external.records import decimal_text
from dyar_ai_engine.quantity.geometry import net_wall_area, polygon_area
from dyar_ai_engine.quantity.types import OpeningInput, Point, RoomInput, WallInput


def check_turkey_wall_finishes(rooms: list[dict[str, Any]]) -> dict[str, Any]:
    compared = 0
    errors: list[Decimal] = []
    skipped = 0
    for room in rooms:
        if room.get("takeoff_status") != "actual" or not room.get("wall_segments_m"):
            skipped += 1
            continue
        walls = []
        openings = []
        height = Decimal(str(room["height_m"]))
        for index, length in enumerate(str(room["wall_segments_m"]).split("+")):
            walls.append(
                WallInput(
                    wall_id=f"w{index}",
                    length_m=str(length),
                    height_m=str(height),
                )
            )
        if room.get("openings"):
            for index, item in enumerate(str(room["openings"]).split(";")):
                count, width, opening_h = item.split("x")
                for copy in range(int(count)):
                    openings.append(
                        OpeningInput(
                            opening_id=f"o{index}-{copy}",
                            kind="other",
                            wall_id="w0",
                            width_m=width,
                            height_m=opening_h,
                        )
                    )
        model = RoomInput(
            room_id=str(room["room_id"]),
            space_key=str(room["room_id"]),
            walls=walls,
            openings=openings,
        )
        total = Decimal("0")
        complete = True
        for wall in model.walls:
            net = net_wall_area(model, wall, deduct=True)
            if net is None:
                complete = False
                break
            total += net
        if not complete:
            skipped += 1
            continue
        if room.get("extra_area_terms"):
            left, right = str(room["extra_area_terms"]).split("*")
            total += Decimal(left) * Decimal(right)
        if room.get("ceiling_term_m2"):
            total += Decimal(str(room["ceiling_term_m2"]))
        published = Decimal(str(room["published_area_m2"]))
        compared += 1
        errors.append(abs(total - published))
    return _summary("turkey_wall_finish", compared, skipped, errors, "m2")


def check_ifc_spaces(path: Path, *, building_id: str) -> dict[str, Any]:
    compared = 0
    skipped = 0
    errors: list[Decimal] = []
    for space in read_spaces(path, building_id=building_id):
        if not space.get("polygon_m") or space.get("published_area_m2") is None:
            skipped += 1
            continue
        points = [
            Point(x=pair[0], y=pair[1])
            for pair in space["polygon_m"]
        ]
        area = polygon_area(points)
        if area is None:
            skipped += 1
            continue
        compared += 1
        errors.append(abs(area - Decimal(str(space["published_area_m2"]))))
    return _summary(f"ifc_space_area:{building_id}", compared, skipped, errors, "m2")


def check_ifc_walls(path: Path, *, building_id: str) -> dict[str, Any]:
    compared = 0
    skipped = 0
    errors: list[Decimal] = []
    unresolved = 0
    for wall in read_walls(path, building_id=building_id):
        if (
            wall.get("length_m") is None
            or wall.get("height_m") is None
            or wall.get("published_net_area_m2") is None
        ):
            skipped += 1
            continue
        if not wall.get("openings_resolved"):
            unresolved += 1
            skipped += 1
            continue
        openings = []
        for index, opening in enumerate(wall["openings"]):
            if opening.get("width_m") is None or opening.get("height_m") is None:
                continue
            openings.append(
                OpeningInput(
                    opening_id=f"o{index}",
                    kind=opening.get("kind") or "other",
                    wall_id="w",
                    width_m=opening["width_m"],
                    height_m=opening["height_m"],
                )
            )
        model = RoomInput(
            room_id=wall["element_id"],
            space_key=wall["element_id"],
            walls=[
                WallInput(
                    wall_id="w",
                    length_m=wall["length_m"],
                    height_m=wall["height_m"],
                    thickness_m=wall.get("thickness_m"),
                )
            ],
            openings=openings,
        )
        net = net_wall_area(model, model.walls[0], deduct=True)
        if net is None:
            skipped += 1
            continue
        compared += 1
        errors.append(abs(net - Decimal(str(wall["published_net_area_m2"]))))
    payload = _summary(f"ifc_wall_net:{building_id}", compared, skipped, errors, "m2")
    payload["unresolved_openings"] = unresolved
    return payload


def check_engine_polygon(points: list[tuple[Decimal, Decimal]]) -> Decimal | None:
    return shoelace_area(points)


def _summary(
    name: str,
    compared: int,
    skipped: int,
    errors: list[Decimal],
    unit: str,
) -> dict[str, Any]:
    return {
        "check": name,
        "compared": compared,
        "skipped": skipped,
        "mae": decimal_text(sum(errors, Decimal("0")) / Decimal(len(errors)), places=6)
        if errors
        else None,
        "max_abs": decimal_text(max(errors)) if errors else None,
        "unit": unit,
        "rules_tuned": False,
    }
