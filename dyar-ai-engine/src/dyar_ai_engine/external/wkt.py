"""Parse simple WKT polygons used by Swiss Dwellings. No invented vertices."""

from __future__ import annotations

import re
from decimal import Decimal

_POLY = re.compile(
    r"POLYGON\s*\(\((.*?)\)\)",
    re.IGNORECASE | re.DOTALL,
)
_POINT = re.compile(r"([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)")


def parse_polygon(wkt: str) -> list[tuple[Decimal, Decimal]] | None:
    """Return the exterior ring without a repeated closing vertex, or None."""
    if not wkt or not str(wkt).strip():
        return None
    match = _POLY.search(str(wkt))
    if match is None:
        return None
    points = [(Decimal(x), Decimal(y)) for x, y in _POINT.findall(match.group(1))]
    if len(points) >= 2 and points[0] == points[-1]:
        points = points[:-1]
    return points if len(points) >= 3 else None


def polygon_sides(points: list[tuple[Decimal, Decimal]]) -> list[Decimal]:
    sides: list[Decimal] = []
    for index, (x1, y1) in enumerate(points):
        x2, y2 = points[(index + 1) % len(points)]
        sides.append(((x2 - x1) ** 2 + (y2 - y1) ** 2).sqrt())
    return sides


def opening_width_m(points: list[tuple[Decimal, Decimal]]) -> Decimal | None:
    """Longer pair of opposite sides of a rectangular opening polygon."""
    sides = polygon_sides(points)
    if len(sides) < 3:
        return None
    return max(sides)
