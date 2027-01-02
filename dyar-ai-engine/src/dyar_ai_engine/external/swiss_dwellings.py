"""Normalize Swiss Dwellings v3.0.0 geometries (Zenodo 7788422, CC BY 4.0).

MSD is derived from this dataset. Independent buildings are counted here only.
Floors that share a plan_id keep one representative floor, not extra projects.
"""

from __future__ import annotations

import csv
import hashlib
from collections.abc import Iterable
from decimal import Decimal
from pathlib import Path
from typing import Any

from shapely.geometry import Polygon

from dyar_ai_engine.drawing.quantities import perimeter, shoelace_area
from dyar_ai_engine.external.records import decimal_text
from dyar_ai_engine.external.wkt import opening_width_m, parse_polygon, polygon_sides
from dyar_ai_engine.geometry.rooms import polygon_area_m2

SOURCE_ID = "zenodo-7788422"
LICENSE = "CC-BY-4.0"
DOI = "10.5281/zenodo.7788422"
ROOM_TYPES = frozenset(
    {
        "ROOM",
        "BEDROOM",
        "LIVING_ROOM",
        "LIVING_DINING",
        "DINING",
        "KITCHEN",
        "KITCHEN_DINING",
        "BATHROOM",
        "CORRIDOR",
        "CORRIDORS_AND_HALLS",
        "STOREROOM",
        "BALCONY",
        "LOGGIA",
        "TERRACE",
        "STAIRCASE",
    }
)


def building_split(building_id: str, *, seed: str = "dyar-ext-geom-v1") -> str:
    digest = hashlib.sha256(f"{seed}:{building_id}".encode()).hexdigest()
    bucket = int(digest[:8], 16) % 100
    if bucket < 70:
        return "train"
    if bucket < 85:
        return "val"
    return "test"


def normalize_swiss_dwellings(
    geometries_csv: Path,
    *,
    residential_only: bool = True,
    unique_plans: bool = True,
) -> dict[str, Any]:
    rooms: list[dict[str, Any]] = []
    openings: list[dict[str, Any]] = []
    walls: list[dict[str, Any]] = []
    buildings: set[str] = set()
    apartments: set[tuple[str, str]] = set()
    chosen_floor: dict[tuple[str, str], str] = {}
    skipped = {"invalid_polygon": 0, "non_residential": 0, "repeat_plan_floor": 0}

    with Path(geometries_csv).open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            building_id = str(row["building_id"])
            buildings.add(building_id)
            if residential_only and row.get("unit_usage") != "RESIDENTIAL":
                skipped["non_residential"] += 1
                continue
            plan_key = (building_id, str(row["plan_id"]))
            floor_id = str(row["floor_id"])
            if unique_plans:
                chosen_floor.setdefault(plan_key, floor_id)
                if floor_id != chosen_floor[plan_key]:
                    skipped["repeat_plan_floor"] += 1
                    continue
            points = parse_polygon(row.get("geometry") or "")
            if points is None:
                skipped["invalid_polygon"] += 1
                continue
            common = {
                "source_id": SOURCE_ID,
                "source_building_id": building_id,
                "source_site_id": str(row["site_id"]),
                "source_plan_id": str(row["plan_id"]),
                "source_floor_id": floor_id,
                "source_apartment_id": str(row.get("apartment_id") or ""),
                "source_unit_id": str(row.get("unit_id") or ""),
                "unit_usage": row.get("unit_usage") or "",
                "split": building_split(building_id),
                "units": "m",
                "license": LICENSE,
                "attribution_doi": DOI,
                "label_status": "actual",
            }
            if row.get("apartment_id"):
                apartments.add((str(row["site_id"]), str(row["apartment_id"])))
            if row["entity_type"] == "area" and row["entity_subtype"] in ROOM_TYPES:
                rooms.append(_room_row(row, points, common))
            elif row["entity_type"] == "opening":
                openings.append(_opening_row(row, points, common))
            elif row["entity_type"] == "separator" and row["entity_subtype"] == "WALL":
                walls.append(_wall_row(row, points, common))

    return {
        "rooms": rooms,
        "openings": openings,
        "walls": walls,
        "independent_buildings": len(buildings),
        "apartments": len(apartments),
        "unique_plans_kept": len(chosen_floor) if unique_plans else None,
        "skipped": skipped,
    }


def _coords(points: list[tuple[Decimal, Decimal]]) -> str:
    return ";".join(f"{decimal_text(x)},{decimal_text(y)}" for x, y in points)


def _geom_id(prefix: str, row: dict[str, str], points: list[tuple[Decimal, Decimal]]) -> str:
    digest = hashlib.sha256(_coords(points).encode()).hexdigest()[:12]
    return f"{SOURCE_ID}:{prefix}:{row.get('floor_id')}:{digest}"


def _shapely_area(points: list[tuple[Decimal, Decimal]]) -> Decimal | None:
    polygon = Polygon([(float(x), float(y)) for x, y in points])
    if polygon.is_empty or not polygon.is_valid:
        return None
    return polygon_area_m2(polygon)


def _room_row(
    row: dict[str, str],
    points: list[tuple[Decimal, Decimal]],
    common: dict[str, Any],
) -> dict[str, Any]:
    engine_area = shoelace_area(points)
    engine_peri = perimeter(points)
    reference = _shapely_area(points)
    return {
        **common,
        "room_id": f"{SOURCE_ID}:{row['area_id']}",
        "source_area_id": str(row["area_id"]),
        "room_type": row["entity_subtype"],
        "polygon": _coords(points),
        "vertex_count": len(points),
        "height_m": decimal_text(row.get("height")),
        "elevation_m": decimal_text(row.get("elevation")),
        "engine_area_m2": decimal_text(engine_area),
        "engine_perimeter_m": decimal_text(engine_peri),
        "reference_area_m2": decimal_text(reference, places=6) if reference is not None else None,
        "area_label_status": "derived",
        "geometry_label_status": "actual",
    }


def _opening_row(
    row: dict[str, str],
    points: list[tuple[Decimal, Decimal]],
    common: dict[str, Any],
) -> dict[str, Any]:
    width = opening_width_m(points)
    kind = {"DOOR": "door", "ENTRANCE_DOOR": "door", "WINDOW": "window"}.get(
        row["entity_subtype"], "other"
    )
    return {
        **common,
        "opening_id": _geom_id("opening", row, points),
        "kind": kind,
        "subtype": row["entity_subtype"],
        "polygon": _coords(points),
        "width_m": decimal_text(width),
        "height_m": decimal_text(row.get("height")),
        "width_label_status": "derived",
        "geometry_label_status": "actual",
    }


def _wall_row(
    row: dict[str, str],
    points: list[tuple[Decimal, Decimal]],
    common: dict[str, Any],
) -> dict[str, Any]:
    sides = polygon_sides(points)
    length = max(sides) if sides else None
    thickness = min(sides) if sides else None
    return {
        **common,
        "wall_id": _geom_id("wall", row, points),
        "polygon": _coords(points),
        "length_m": decimal_text(length),
        "thickness_m": decimal_text(thickness),
        "height_m": decimal_text(row.get("height")),
        "length_label_status": "derived",
        "geometry_label_status": "actual",
    }


def measure_engine_geometry(rooms: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """Compare engine shoelace/perimeter with Shapely on the same polygons."""
    area_err: list[Decimal] = []
    peri_err: list[Decimal] = []
    compared = 0
    skipped = 0
    over_1pct = 0
    for room in rooms:
        points = _points_from_text(str(room["polygon"]))
        engine_area = shoelace_area(points)
        engine_peri = perimeter(points)
        reference = _shapely_area(points)
        if engine_area is None or engine_peri is None or reference is None:
            skipped += 1
            continue
        compared += 1
        delta = abs(engine_area - reference)
        area_err.append(delta)
        if reference > 0 and delta / reference > Decimal("0.01"):
            over_1pct += 1
        poly = Polygon([(float(x), float(y)) for x, y in points])
        peri_err.append(abs(engine_peri - Decimal(str(poly.length))))
    return {
        "rooms_compared": compared,
        "rooms_skipped": skipped,
        "area_mae_m2": _mean(area_err),
        "area_max_m2": decimal_text(max(area_err)) if area_err else None,
        "area_over_1pct": over_1pct,
        "perimeter_mae_m": _mean(peri_err),
        "perimeter_max_m": decimal_text(max(peri_err)) if peri_err else None,
        "note": (
            "Engine helpers quantize to 0.01 m2 or 0.01 m. Reference is Shapely "
            "on the same source polygon. Engine rules were not tuned."
        ),
    }


def _points_from_text(text: str) -> list[tuple[Decimal, Decimal]]:
    points = []
    for pair in text.split(";"):
        if not pair:
            continue
        x, y = pair.split(",")
        points.append((Decimal(x), Decimal(y)))
    return points


def _mean(values: list[Decimal]) -> str | None:
    if not values:
        return None
    return decimal_text(sum(values, Decimal("0")) / Decimal(len(values)), places=6)
