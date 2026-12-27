"""Manual correction JSON. Does not invent sizes; requires a source_uri."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.drawing.types import CanonicalDrawing, Point2


class ManualCorrection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_uri: str
    meters_per_point: Decimal | None = None
    room_polygons: dict[str, list[Point2]] = Field(default_factory=dict)
    notes: str = ""


def apply_corrections(drawing: CanonicalDrawing, correction: ManualCorrection) -> CanonicalDrawing:
    if not correction.source_uri.strip():
        raise ValueError("manual correction requires source_uri")
    updated = drawing.model_copy(deep=True)
    if correction.meters_per_point is not None:
        updated.scale.meters_per_point = correction.meters_per_point
        updated.scale.source = f"manual:{correction.source_uri}"
        updated.scale.complete = True
    for room in updated.rooms:
        if room.room_id in correction.room_polygons:
            room.polygon_m = correction.room_polygons[room.room_id]
            room.source_evidence.append(f"manual correction {correction.source_uri}")
    updated.notes = (updated.notes + " " + correction.notes).strip()
    return updated
