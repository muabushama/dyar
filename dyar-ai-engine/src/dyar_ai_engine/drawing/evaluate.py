"""Compare extracted quantities to an engineer-reviewed golden. Exact Decimal."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from dyar_ai_engine.drawing.types import CanonicalDrawing


class QuantityMismatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    computed: str | None
    reference: str | None


class GoldenQuantities(BaseModel):
    model_config = ConfigDict(extra="forbid")

    marker: str = "SYNTHETIC"
    review_status: str = "engineer_reviewed"
    reviewer: str
    expected: dict[str, str | None]


def evaluate(drawing: CanonicalDrawing, golden: GoldenQuantities) -> list[QuantityMismatch]:
    mismatches: list[QuantityMismatch] = []
    by_name: dict[str, Decimal | None] = {}
    for item in drawing.quantities:
        if item.space_key != "living":
            continue
        current = by_name.get(item.name)
        if current is None:
            by_name[item.name] = item.value
    for name, expected_raw in golden.expected.items():
        computed = by_name.get(name)
        expected = None if expected_raw is None else Decimal(expected_raw)
        if computed != expected:
            mismatches.append(
                QuantityMismatch(
                    name=name,
                    computed=None if computed is None else format(computed, "f"),
                    reference=expected_raw,
                )
            )
    return mismatches
