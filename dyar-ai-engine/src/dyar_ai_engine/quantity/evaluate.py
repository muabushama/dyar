"""Exact Decimal comparison to engineer-reviewed measurements."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict

from dyar_ai_engine.quantity.traces import qty_text
from dyar_ai_engine.quantity.types import QuantityResult


class GoldenLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_id: str
    installed: str | None
    purchasing: str | None = None
    unit: str
    basis: str | None = None


class GoldenQuantities(BaseModel):
    model_config = ConfigDict(extra="forbid")

    marker: str = "SYNTHETIC"
    review_status: str = "engineer_reviewed"
    reviewer: str
    lines: list[GoldenLine]


def evaluate(result: QuantityResult, golden: GoldenQuantities) -> list[str]:
    by_id = {line.line_id: line for line in result.lines}
    mismatches: list[str] = []
    for expected in golden.lines:
        actual = by_id.get(expected.line_id)
        if actual is None:
            mismatches.append(f"missing {expected.line_id}")
            continue
        got = None if actual.installed is None else qty_text(actual.installed)
        if got != expected.installed:
            mismatches.append(
                f"{expected.line_id} installed {got} != {expected.installed}"
            )
        if expected.purchasing is not None:
            purch = None if actual.purchasing is None else qty_text(actual.purchasing)
            if purch != expected.purchasing:
                mismatches.append(
                    f"{expected.line_id} purchasing {purch} != {expected.purchasing}"
                )
        if actual.unit != expected.unit:
            mismatches.append(f"{expected.line_id} unit {actual.unit} != {expected.unit}")
    return mismatches
