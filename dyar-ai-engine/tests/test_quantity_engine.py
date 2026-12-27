from decimal import Decimal
from pathlib import Path

from dyar_ai_engine.quantity.corrections import ApprovedCorrection
from dyar_ai_engine.quantity.engine import (
    load_packaged_takeoff,
    recalculate,
    run_synthetic_takeoff,
    run_takeoff,
)
from dyar_ai_engine.quantity.geometry import polygon_area
from dyar_ai_engine.quantity.policy import pending_approval_ids
from dyar_ai_engine.quantity.types import Point, TakeoffModel


def test_synthetic_matches_engineer_reviewed() -> None:
    run = run_synthetic_takeoff()
    assert run.result.verified is True
    assert run.result.mismatches == []
    by_id = {line.line_id: line for line in run.result.lines}
    assert by_id["living.floor_finish"].installed == Decimal("20.00")
    assert by_id["living.floor_finish"].purchasing == Decimal("21.00")
    assert by_id["living.plastering"].installed == Decimal("48.96")
    assert by_id["living.masonry"].installed == Decimal("10.50")
    assert by_id["bath.masonry"].installed == Decimal("3.60")
    assert by_id["bath.waterproofing"].installed == Decimal("16.96")
    assert by_id["terrace.floor_finish"].scope == "roof_outdoor"
    assert by_id["living.decorative_molding"].basis == "directly_measured"
    assert by_id["living.electrical_point"].basis == "directly_measured"
    assert by_id["living.plastering"].basis == "deterministically_calculated"
    hidden = by_id["living.hidden_service"]
    assert hidden.installed is None
    assert hidden.basis == "unknown_needs_review"
    assert by_id["living.gypsum_board"].purchasing is None
    assert pending_approval_ids()


def test_no_invented_waste_or_hidden_length() -> None:
    run = run_synthetic_takeoff()
    plaster = next(line for line in run.result.lines if line.line_id == "living.plastering")
    assert plaster.purchasing is None
    hidden = next(line for line in run.result.lines if line.family == "hidden_service")
    assert hidden.installed is None
    assert "invent" in hidden.notes or "not invented" in hidden.notes


def test_opening_without_height_blocks_wall_net() -> None:
    model = load_packaged_takeoff("complete.json")
    for room in model.rooms:
        for opening in room.openings:
            if opening.opening_id == "door-L":
                opening.height_m = None
    result = run_takeoff(model)
    plaster = next(line for line in result.lines if line.line_id == "living.plastering")
    assert plaster.installed is None
    assert plaster.basis == "unknown_needs_review"
    assert result.verified is False


def test_unreviewed_not_verified() -> None:
    model = load_packaged_takeoff("complete.json")
    model.review_status = "unreviewed"
    result = run_takeoff(model)
    assert result.verified is False


def test_correction_recalculates_dependents() -> None:
    model = load_packaged_takeoff("complete.json")
    before = run_takeoff(model)
    old = next(line for line in before.lines if line.line_id == "living.plastering")
    result = recalculate(
        model,
        ApprovedCorrection(
            source_uri="synthetic://height-note",
            reviewer="SYNTHETIC reviewer",
            wall_heights={"L-N": Decimal("3.00")},
            notes="north wall height corrected",
        ),
    )
    new = next(line for line in result.lines if line.line_id == "living.plastering")
    assert new.installed == Decimal("50.46")
    assert new.installed != old.installed
    assert "wall:L-N" in new.depends_on


def test_irregular_polygon_area() -> None:
    points = [
        Point(x=Decimal("0"), y=Decimal("0")),
        Point(x=Decimal("3"), y=Decimal("0")),
        Point(x=Decimal("3"), y=Decimal("1")),
        Point(x=Decimal("1"), y=Decimal("1")),
        Point(x=Decimal("1"), y=Decimal("2")),
        Point(x=Decimal("0"), y=Decimal("2")),
    ]
    assert polygon_area(points) == Decimal("4.00")


def test_float_rejected() -> None:
    try:
        TakeoffModel.model_validate(
            {
                "takeoff_id": "x",
                "rooms": [
                    {
                        "room_id": "r",
                        "space_key": "r",
                        "polygon_m": [{"x": 1.5, "y": 0}],
                    }
                ],
            }
        )
    except Exception as exc:
        assert "float" in str(exc).casefold()
    else:
        raise AssertionError("float polygon must be rejected")


def test_write_artifact(tmp_path: Path) -> None:
    from dyar_ai_engine.quantity.engine import write_result

    run = run_synthetic_takeoff()
    path = write_result(run.result, tmp_path)
    assert path.is_file()
    assert "quantity" in path.parts
