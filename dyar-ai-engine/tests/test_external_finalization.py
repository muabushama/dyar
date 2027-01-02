from __future__ import annotations

from decimal import Decimal
from pathlib import Path

from dyar_ai_engine.drawing.quantities import shoelace_area
from dyar_ai_engine.external.residential_boq import parse_wall_takeoff
from dyar_ai_engine.external.swiss_dwellings import (
    building_split,
    measure_engine_geometry,
    normalize_swiss_dwellings,
)
from dyar_ai_engine.external.wkt import parse_polygon
from dyar_ai_engine.quantity.geometry import net_wall_area
from dyar_ai_engine.quantity.types import OpeningInput, RoomInput, WallInput

FIXTURES = Path(__file__).parent / "fixtures" / "synthetic"


def test_parse_wall_takeoff_reads_segments_and_openings() -> None:
    parsed = parse_wall_takeoff("=(5.1+2.5+0.6)*2.6-(0.8*1.2+0.8*2.2)")
    assert parsed is not None
    assert parsed["segments_m"] == ["5.1", "2.5", "0.6"]
    assert parsed["height_m"] == "2.6"
    assert parsed["openings"][0]["width_m"] == "0.8"


def test_parse_wall_takeoff_rejects_unknown_shape() -> None:
    assert parse_wall_takeoff("=SUM(A1:A3)") is None


def test_swiss_mini_keeps_one_floor_per_plan() -> None:
    payload = normalize_swiss_dwellings(FIXTURES / "swiss_dwellings_mini.csv")
    rooms = payload["rooms"]
    assert payload["independent_buildings"] == 3
    assert {row["source_floor_id"] for row in rooms if row["source_building_id"] == "10"} == {
        "1000"
    }
    assert all(row["unit_usage"] == "RESIDENTIAL" for row in rooms)
    assert {row["split"] for row in rooms} <= {"train", "val", "test"}
    assert building_split("10") == building_split("10")


def test_engine_area_matches_rectangle() -> None:
    points = parse_polygon("POLYGON ((0 0, 4 0, 4 3, 0 3, 0 0))")
    assert points is not None
    assert shoelace_area(points) == Decimal("12.00")
    payload = normalize_swiss_dwellings(FIXTURES / "swiss_dwellings_mini.csv")
    measured = measure_engine_geometry(payload["rooms"])
    assert measured["rooms_compared"] >= 3
    assert Decimal(measured["area_mae_m2"]) <= Decimal("0.01")


def test_wall_finish_deducts_openings() -> None:
    room = RoomInput(
        room_id="r1",
        space_key="r1",
        walls=[WallInput(wall_id="w0", length_m="4", height_m="2.5")],
        openings=[
            OpeningInput(opening_id="d1", kind="door", wall_id="w0", width_m="0.9", height_m="2.1")
        ],
    )
    net = net_wall_area(room, room.walls[0], deduct=True)
    assert net == Decimal("4") * Decimal("2.5") - Decimal("0.9") * Decimal("2.1")
