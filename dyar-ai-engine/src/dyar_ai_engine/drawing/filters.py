"""Scale-invariant room-shape filters. Bounds come from Swiss Dwellings compactness."""

from __future__ import annotations

from collections.abc import Sequence
from math import pi

# Swiss Dwellings residential rooms (Zenodo 7788422): compactness 4πA/P² is almost
# always above 0.28 and below 0.98. Aspect of the axis-aligned bounding box stays
# under 8 for interior rooms. These are shape tests, not metre quantities.
MIN_COMPACTNESS = 0.28
MAX_COMPACTNESS = 0.98
MAX_ASPECT = 8.0
MIN_POLYGON_PT2 = 400.0
MAX_PAGE_FRACTION = 0.85


def compactness(area: float, perimeter: float) -> float | None:
    if area <= 0 or perimeter <= 0:
        return None
    return float((4.0 * pi * area) / (perimeter * perimeter))


def aspect_ratio(width: float, height: float) -> float | None:
    short, long = sorted((abs(width), abs(height)))
    if short <= 0:
        return None
    return long / short


def plausible_room_shape(
    *,
    area_pt2: float,
    perimeter_pt: float,
    width_pt: float,
    height_pt: float,
    page_area_pt2: float | None = None,
) -> bool:
    if area_pt2 < MIN_POLYGON_PT2:
        return False
    if page_area_pt2 and area_pt2 / page_area_pt2 > MAX_PAGE_FRACTION:
        return False
    shape = compactness(area_pt2, perimeter_pt)
    if shape is None or shape < MIN_COMPACTNESS or shape > MAX_COMPACTNESS:
        return False
    aspect = aspect_ratio(width_pt, height_pt)
    return aspect is not None and aspect <= MAX_ASPECT


def polygon_metrics(coords: Sequence[tuple[float, float]]) -> tuple[float, float, float, float]:
    """Return area, perimeter, bbox width, bbox height in the same unit as coords."""
    if len(coords) < 3:
        return 0.0, 0.0, 0.0, 0.0
    ring = list(coords)
    if ring[0] != ring[-1]:
        ring = [*ring, ring[0]]
    area = 0.0
    peri = 0.0
    xs = [pt[0] for pt in ring[:-1]]
    ys = [pt[1] for pt in ring[:-1]]
    for (x1, y1), (x2, y2) in zip(ring[:-1], ring[1:], strict=True):
        area += x1 * y2 - x2 * y1
        dx = x2 - x1
        dy = y2 - y1
        peri += (dx * dx + dy * dy) ** 0.5
    return abs(area) / 2.0, peri, max(xs) - min(xs), max(ys) - min(ys)
