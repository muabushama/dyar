"""SYNTHETIC training corpus. Not independent real DYAR projects. Not an eval set."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.train.types import FAMILIES, FeatureRow

MARKER = "SYNTHETIC"
HOLDOUT_ID = "SYNTH-ML-HOLD"
DEV_IDS = tuple(f"SYNTH-ML-{index:02d}" for index in range(1, 10))
DATASET_ID = "synthetic-ml-v1"


def synthetic_corpus() -> tuple[list[FeatureRow], str]:
    rows: list[FeatureRow] = []
    for index, project_id in enumerate(DEV_IDS, start=1):
        rows.extend(_project_rows(project_id, index=index, split="development"))
    rows.extend(_project_rows(HOLDOUT_ID, index=99, split="holdout"))
    return rows, HOLDOUT_ID


def _project_rows(project_id: str, *, index: int, split: str) -> list[FeatureRow]:
    indoor = Decimal(80 + index * 15)
    outdoor = Decimal(10 + (index % 3) * 8)
    rooms = 4 + index % 5
    indoor_rooms = rooms - (1 if index % 4 == 0 else 0)
    outdoor_rooms = rooms - indoor_rooms
    walls = 8 + index % 4
    wall_len = (indoor.sqrt() * 4).quantize(Decimal("0.01"))
    doors = 2 + index % 3
    windows = 3 + index % 4
    openings = doors + windows
    ceiling = indoor
    terrace = 1 if index % 3 == 0 else 0
    storeys = 1 if index < 6 else 2
    year_index = 2020 + (index % 5)
    scope = {
        "paint": 1,
        "tile": 1,
        "gypsum": 1 if index % 2 else 0,
        "electrical": 1,
        "plumbing": 1 if index > 2 else 0,
        "carpentry": 1 if index % 3 == 0 else 0,
    }
    design = {
        "tile": scope["tile"],
        "paint": scope["paint"],
        "gypsum": scope["gypsum"],
        "wood": scope["carpentry"],
    }
    paired = split == "development" and index % 2 == 1
    project_value = (
        indoor * Decimal("1200")
        + outdoor * Decimal("400")
        + Decimal(rooms) * Decimal("8000")
        + Decimal(scope["gypsum"]) * Decimal("15000")
        + Decimal(scope["carpentry"]) * Decimal("22000")
    )
    rows: list[FeatureRow] = []
    for family_code, family in enumerate(FAMILIES):
        present = scope[family]
        qty = _quantity(family, indoor, rooms, openings, present, index=index)
        contracted = qty
        deviation = None
        if paired and present:
            deviation = (contracted * Decimal("0.05")).quantize(Decimal("0.01"))
        scoring = {
            "paint": Decimal("45"),
            "tile": Decimal("87.5"),
            "gypsum": Decimal("60"),
            "electrical": Decimal("25"),
            "plumbing": Decimal("40"),
            "carpentry": Decimal("90"),
        }[family]
        rows.append(
            FeatureRow(
                project_id=project_id,
                split=split,  # type: ignore[arg-type]
                row_id=f"{project_id}:{family}",
                family=family,
                indoor_area_m2=indoor,
                outdoor_area_m2=outdoor,
                room_count=rooms,
                indoor_room_count=indoor_rooms,
                outdoor_room_count=outdoor_rooms,
                wall_length_m=wall_len,
                wall_count=walls,
                opening_count=openings,
                door_count=doors,
                window_count=windows,
                ceiling_area_m2=ceiling,
                design_tile=design["tile"],
                design_paint=design["paint"],
                design_gypsum=design["gypsum"],
                design_wood=design["wood"],
                scope_paint=scope["paint"],
                scope_tile=scope["tile"],
                scope_gypsum=scope["gypsum"],
                scope_electrical=scope["electrical"],
                scope_plumbing=scope["plumbing"],
                scope_carpentry=scope["carpentry"],
                storeys=storeys,
                year_index=year_index,
                has_terrace=terrace,
                family_code=family_code,
                present=present,
                quantity=qty,
                deviation=deviation,
                project_value=project_value,
                scoring_unit_rate=scoring,
                paired=paired,
                marker=MARKER,
            )
        )
    return rows


def _quantity(
    family: str,
    indoor: Decimal,
    rooms: int,
    openings: int,
    present: int,
    *,
    index: int,
) -> Decimal | None:
    if not present:
        return Decimal("0")
    bump = Decimal("1") + Decimal(index % 5) / Decimal("100")
    if family == "paint":
        return (indoor * Decimal("2.4") * bump).quantize(Decimal("0.01"))
    if family == "tile":
        return (indoor * bump).quantize(Decimal("0.01"))
    if family == "gypsum":
        return (indoor * bump).quantize(Decimal("0.01"))
    if family == "electrical":
        return Decimal(rooms * 6 + openings + index % 3)
    if family == "plumbing":
        return Decimal(rooms * 3 + index % 2)
    if family == "carpentry":
        return Decimal(rooms + index % 2)
    return None
