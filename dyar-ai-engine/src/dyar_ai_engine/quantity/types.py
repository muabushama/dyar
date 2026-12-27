"""Takeoff inputs and quantity lines. Floats are rejected. Missing stays missing."""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator

from dyar_ai_engine.money import MoneyError, parse_money

ReviewStatus = Literal["engine_synthetic", "engineer_reviewed", "unreviewed"]
RoomKind = Literal["interior", "roof_outdoor"]
QtyUnit = Literal["m2", "lm", "m3", "count", "kg", "lump_sum"]
QuantityBasis = Literal[
    "directly_measured",
    "deterministically_calculated",
    "historically_estimated",
    "unknown_needs_review",
]
WorkFamily = Literal[
    "demolition",
    "masonry",
    "plastering",
    "painting",
    "floor_finish",
    "wall_cladding",
    "waterproofing",
    "gypsum_board",
    "skirting",
    "decorative_molding",
    "door",
    "window",
    "electrical_point",
    "plumbing_fixture",
    "lighting",
    "carpentry",
    "aluminum",
    "hidden_service",
]


def _optional_decimal(value: Any) -> Any:
    if value is None or value == "":
        return None
    if isinstance(value, float):
        raise MoneyError("IEEE-754 float is not allowed for quantities")
    return parse_money(value)


OptionalDec = Annotated[Decimal | None, BeforeValidator(_optional_decimal)]


class Point(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: OptionalDec
    y: OptionalDec


class OpeningInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    opening_id: str
    kind: Literal["door", "window", "other"] = "other"
    wall_id: str | None = None
    width_m: OptionalDec = None
    height_m: OptionalDec = None


class WallInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wall_id: str
    length_m: OptionalDec = None
    height_m: OptionalDec = None
    thickness_m: OptionalDec = None
    shared_with: str | None = None
    count_structure: bool = True


class SurfaceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    family: WorkFamily
    coverage: OptionalDec = None
    wall_id: str | None = None
    target: Literal["walls", "ceiling", "floor", "explicit"] = "walls"
    length_m: OptionalDec = None
    wet_height_m: OptionalDec = None
    lump: bool = False


class CountInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    electrical_points: int | None = None
    lighting: int | None = None
    plumbing_fixtures: int | None = None


class RoomInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_id: str
    space_key: str
    kind: RoomKind = "interior"
    demolition: bool = False
    polygon_m: list[Point] = Field(default_factory=list)
    walls: list[WallInput] = Field(default_factory=list)
    openings: list[OpeningInput] = Field(default_factory=list)
    surfaces: list[SurfaceInput] = Field(default_factory=list)
    counts: CountInput = Field(default_factory=CountInput)
    scope_exclusions: list[str] = Field(default_factory=list)


class WastePolicy(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rates: dict[str, OptionalDec] = Field(default_factory=dict)


class TakeoffPolicy(BaseModel):
    model_config = ConfigDict(extra="forbid")

    policy_id: str = "dyar-qs-v1"
    deduct_openings: bool = True
    waste: WastePolicy = Field(default_factory=WastePolicy)
    kg_per_lm: dict[str, OptionalDec] = Field(default_factory=dict)
    historical_factors: dict[str, OptionalDec] = Field(default_factory=dict)


class TakeoffModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    marker: str = "SYNTHETIC"
    takeoff_id: str
    geometry_verified: bool = False
    review_status: ReviewStatus = "unreviewed"
    reviewer: str | None = None
    policy: TakeoffPolicy = Field(default_factory=TakeoffPolicy)
    rooms: list[RoomInput] = Field(default_factory=list)
    notes: str = ""

    @field_validator("rooms")
    @classmethod
    def unique_rooms(cls, rooms: list[RoomInput]) -> list[RoomInput]:
        ids = [room.room_id for room in rooms]
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate room_id")
        return rooms


class QuantityLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_id: str
    family: WorkFamily
    room_key: str
    unit: QtyUnit
    installed: OptionalDec = None
    purchasing: OptionalDec = None
    basis: QuantityBasis
    scope: Literal["interior", "roof_outdoor", "excluded"] = "interior"
    source_refs: list[str] = Field(default_factory=list)
    depends_on: list[str] = Field(default_factory=list)
    expression: str = ""
    operands: dict[str, str] = Field(default_factory=dict)
    steps: list[dict[str, str]] = Field(default_factory=list)
    trace_status: Literal["complete", "incomplete", "blocked"] = "incomplete"
    notes: str = ""


class QuantityResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    takeoff_id: str
    policy_id: str
    marker: str
    review_status: ReviewStatus
    geometry_verified: bool
    lines: list[QuantityLine]
    incomplete_ids: list[str] = Field(default_factory=list)
    pending_approvals: list[str] = Field(default_factory=list)
    mismatches: list[str] = Field(default_factory=list)
    verified: bool = False
    synthetic: bool = True
