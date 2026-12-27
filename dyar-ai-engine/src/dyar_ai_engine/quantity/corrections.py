"""Approved corrections. Dependents are recomputed from the patched model."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.quantity.types import TakeoffModel


class ApprovedCorrection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_uri: str
    reviewer: str
    wall_heights: dict[str, Decimal] = Field(default_factory=dict)
    notes: str = ""


def apply_corrections(model: TakeoffModel, correction: ApprovedCorrection) -> TakeoffModel:
    if not correction.source_uri.strip() or not correction.reviewer.strip():
        raise ValueError("approved correction requires source_uri and reviewer")
    updated = model.model_copy(deep=True)
    for room in updated.rooms:
        for wall in room.walls:
            if wall.wall_id in correction.wall_heights:
                wall.height_m = correction.wall_heights[wall.wall_id]
    updated.notes = (updated.notes + " " + correction.notes).strip()
    updated.reviewer = correction.reviewer
    return updated
