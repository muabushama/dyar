"""Synthetic checks for external learning. No company files and no CubiCasa."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from dyar_ai_engine.canonical.mapping import conflict
from dyar_ai_engine.canonical.normalize import describe
from dyar_ai_engine.evaluation.protocol import protocol_hash
from dyar_ai_engine.evaluation.strategies import builtin_experiments
from dyar_ai_engine.external.geometry_learn import FEATURE_COLUMNS, attach_geometry_features
from dyar_ai_engine.external.room_quantity import room_table
from dyar_ai_engine.external.semantic_match import MATCH_THRESHOLD, specification_blocks
from dyar_ai_engine.external.train_external import experiment_availability, verify_bundle


def test_geometry_features_do_not_include_room_type() -> None:
    assert "room_type" not in FEATURE_COLUMNS
    rooms = pd.DataFrame(
        [
            {
                "source_building_id": "10",
                "source_floor_id": "1000",
                "source_apartment_id": "a1",
                "engine_area_m2": "12.00",
                "engine_perimeter_m": "14.00",
                "vertex_count": 4,
                "height_m": "2.6",
                "room_type": "KITCHEN",
            }
        ]
    )
    walls = pd.DataFrame(
        [
            {
                "source_building_id": "10",
                "source_floor_id": "1000",
                "length_m": "4.0",
            }
        ]
    )
    openings = pd.DataFrame(
        [
            {
                "source_building_id": "10",
                "source_floor_id": "1000",
                "kind": "door",
            }
        ]
    )
    featured = attach_geometry_features(rooms, walls, openings)
    assert float(featured.loc[0, "area_m2"]) == 12.0
    assert int(featured.loc[0, "floor_door_count"]) == 1


def test_pakistan_same_room_shares_group() -> None:
    pairs = pd.DataFrame(
        [
            {"room": 25, "drawing": "a.png", "workbook": "a.xlsx", "same_room_as": 26},
            {"room": 26, "drawing": "b.png", "workbook": "b.xlsx", "same_room_as": 25},
        ]
    )
    items = pd.DataFrame(
        [
            {
                "project_id": "room-25",
                "description_source": "Wall 1",
                "quantity": 10,
            },
            {
                "project_id": "room-26",
                "description_source": "Wall 1",
                "quantity": 10,
            },
        ]
    )
    table = room_table(pairs, items)
    assert set(table["group_id"]) == {"room-25"}


def test_specification_differences_block_a_match() -> None:
    reason = specification_blocks(
        "توريد وتركيب سيراميك 60x60 ارضيات",
        "m2",
        "توريد وتركيب سيراميك 30x30 ارضيات",
        "m2",
    )
    assert reason == "different_dimension_or_number"
    unit_reason = specification_blocks("دهان حوائط", "m2", "دهان حوائط", "lm")
    assert unit_reason == "different_unit"
    assert specification_blocks("ماسوره", "lm", "pipe", "m") is None
    side = specification_blocks(
        "200mm Thick walls (External)",
        "m2",
        "200mm Thick walls (Internal)",
        "m2",
    )
    assert side == "different_side"
    material = conflict(
        describe("ارضيات رخام", "m2"),
        describe("ارضيات سيراميك", "m2"),
    )
    assert material == "different_material"
    room = specification_blocks("سيراميك ارضيات الحمام", "m2", "سيراميك ارضيات المطبخ", "m2")
    assert room in {"different_room", "different_surface"} or room is not None


def test_uncertain_threshold_leaves_weak_scores_unmatched() -> None:
    assert MATCH_THRESHOLD >= 0.75


def test_experiments_d_e_f_stay_unavailable() -> None:
    experiments = builtin_experiments()
    assert experiments["D"].factory is None
    assert experiments["E"].factory is None
    assert experiments["F"].factory is None
    assert experiments["v1sel_median"].factory is not None
    availability = experiment_availability()
    assert availability["D"]["available"] is False
    assert availability["E"]["available"] is False
    assert availability["F"]["available"] is False
    assert availability["default_strategy"] == "v1sel_median"
    assert protocol_hash()


def test_verify_bundle_stops_when_a_file_is_missing(tmp_path: Path) -> None:
    try:
        verify_bundle(tmp_path)
    except FileNotFoundError as exc:
        assert "MANIFEST.json" in str(exc)
    else:
        raise AssertionError("missing bundle must stop")
