"""Versioned engineering baselines. Not learned. Pending owner sign-off for real BOQs."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.train.types import FeatureRow

POLICY_ID = "dyar-ml-eng-v1"


def engineering_present(row: FeatureRow) -> int:
    mapping = {
        "paint": row.scope_paint,
        "tile": row.scope_tile,
        "gypsum": row.scope_gypsum,
        "electrical": row.scope_electrical,
        "plumbing": row.scope_plumbing,
        "carpentry": row.scope_carpentry,
    }
    return int(mapping.get(row.family, 0))


def engineering_quantity(row: FeatureRow) -> Decimal:
    if not engineering_present(row):
        return Decimal("0")
    if row.family == "paint":
        return (row.indoor_area_m2 * Decimal("2.4")).quantize(Decimal("0.01"))
    if row.family == "tile":
        return row.indoor_area_m2.quantize(Decimal("0.01"))
    if row.family == "gypsum":
        return row.indoor_area_m2.quantize(Decimal("0.01"))
    if row.family == "electrical":
        return Decimal(row.room_count * 6 + row.opening_count)
    if row.family == "plumbing":
        return Decimal(row.room_count * 3)
    if row.family == "carpentry":
        return Decimal(row.room_count)
    return Decimal("0")


def engineering_project_value(row: FeatureRow) -> Decimal:
    return (
        row.indoor_area_m2 * Decimal("1200")
        + row.outdoor_area_m2 * Decimal("400")
        + Decimal(row.room_count) * Decimal("8000")
        + Decimal(row.scope_gypsum) * Decimal("15000")
        + Decimal(row.scope_carpentry) * Decimal("22000")
    )
