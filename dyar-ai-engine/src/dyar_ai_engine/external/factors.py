"""Residential quantity ratios from licensed geometry. Missing stays missing."""

from __future__ import annotations

from collections import Counter
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import pandas as pd

from dyar_ai_engine.external.records import decimal_text, write_json

# Finishing wall-to-floor medians used only when a drawing floor area exists.


def _decimal(value: object) -> Decimal | None:
    if value in (None, ""):
        return None
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    return number if number.is_finite() and number > 0 else None


def _median(values: list[Decimal]) -> Decimal | None:
    if not values:
        return None
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[mid]
    return ((ordered[mid - 1] + ordered[mid]) / Decimal(2)).quantize(Decimal("0.0001"))


def ratios_from_resplan(rooms: pd.DataFrame, walls: pd.DataFrame) -> dict[str, Any]:
    if rooms.empty:
        return {"n_plans": 0, "wall_length_per_floor_m_per_m2": None}
    area = rooms.copy()
    area["area_m2"] = pd.to_numeric(area["area_m2"], errors="coerce")
    floor = area.groupby("source_building_id")["area_m2"].sum()
    length = walls.copy()
    length["length_m"] = (
        pd.to_numeric(length.get("length_m"), errors="coerce")
        if not walls.empty
        else pd.Series(dtype=float)
    )
    wall = (
        length.groupby("source_building_id")["length_m"].sum()
        if not walls.empty and "length_m" in length
        else pd.Series(dtype=float)
    )
    joined = pd.concat([floor.rename("floor"), wall.rename("wall")], axis=1).dropna()
    joined = joined[(joined["floor"] > 0) & (joined["wall"] > 0)]
    ratios = [Decimal(str(row.wall)) / Decimal(str(row.floor)) for row in joined.itertuples()]
    return {
        "n_plans": int(floor.shape[0]),
        "n_ratio": len(ratios),
        "wall_length_per_floor_m_per_m2": decimal_text(_median(ratios)),
        "source": "resplan",
        "license": "CC-BY-4.0",
    }


def ratios_from_gni(buildings: pd.DataFrame) -> dict[str, Any]:
    if buildings.empty:
        return {"n_buildings": 0, "wall_to_floor": None}
    usable = buildings[buildings["wall_to_floor"].notna()].copy()
    values = [_decimal(v) for v in usable["wall_to_floor"].tolist()]
    values = [item for item in values if item is not None]
    return {
        "n_buildings": int(len(buildings)),
        "n_ratio": len(values),
        "wall_to_floor": decimal_text(_median(values)),
        "source": "gni-bim",
        "license": "CC-BY-4.0",
        "note": (
            "Uses published or extruded wall area over published space area. "
            "Height is not invented."
        ),
    }


def combine_qty_factors(
    *,
    swiss_existing: dict[str, Any] | None,
    resplan: dict[str, Any],
    gni: dict[str, Any],
) -> dict[str, Any]:
    """Disclose sources. Do not convert foreign prices. Do not invent height."""
    wall_to_floor = _decimal((gni or {}).get("wall_to_floor")) or _decimal(
        (swiss_existing or {}).get("wall_to_floor")
    )
    payload = {
        "wall_to_floor": decimal_text(wall_to_floor),
        "wall_source": "gni-bim"
        if _decimal((gni or {}).get("wall_to_floor"))
        else (swiss_existing or {}).get("wall_source"),
        "floor_to_floor": (swiss_existing or {}).get("floor_to_floor") or "1",
        "floor_source": (swiss_existing or {}).get("floor_source") or "identity",
        "ceiling_to_ceiling": (swiss_existing or {}).get("ceiling_to_ceiling") or "1",
        "ceiling_source": (swiss_existing or {}).get("ceiling_source") or "identity",
        "resplan_wall_length_per_floor": resplan.get("wall_length_per_floor_m_per_m2"),
        "resplan_plans": resplan.get("n_plans"),
        "gni_buildings": gni.get("n_buildings"),
        "gni_ratio_n": gni.get("n_ratio"),
        "foreign_rates_converted_to_egp": False,
        "promoted": False,
        "note": (
            "Applied only when a measured drawing floor exists. Protocol experiment E stays "
            "unavailable: these ratios are not paired DYAR BOQ quantities."
        ),
    }
    return payload


def write_factors(payload: dict[str, Any], dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    write_json(payload, dest)
    return dest


def family_histogram(rooms: pd.DataFrame) -> dict[str, int]:
    counts: Counter[str] = Counter(str(v) for v in rooms.get("kind", pd.Series(dtype=str)).tolist())
    return dict(counts)
