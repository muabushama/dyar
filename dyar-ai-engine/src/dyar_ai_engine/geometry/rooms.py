"""2D room geometry helpers (Shapely). Measured areas only — no invented sizes."""

from __future__ import annotations

from decimal import Decimal

from shapely.geometry import Polygon

# Synthetic living-room outline in metres. Not a real project.
SYNTHETIC_ROOM_METRES = ((0.0, 0.0), (5.0, 0.0), (5.0, 4.0), (0.0, 4.0))


def synthetic_room_polygon() -> Polygon:
    return Polygon(SYNTHETIC_ROOM_METRES)


def polygon_area_m2(polygon: Polygon) -> Decimal:
    if polygon.is_empty or not polygon.is_valid:
        raise ValueError("room polygon is empty or invalid; will not fabricate an area")
    # Geometry is metric; Decimal conversion is from a measured float area of a
    # synthetic polygon. Production takeoff must attach provenance separately.
    return Decimal(str(polygon.area))
