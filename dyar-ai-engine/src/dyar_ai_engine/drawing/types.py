"""Canonical 2D geometry for later 2D-to-3D. World quantities are Decimal."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.provenance import ObservationKind

PageClass = Literal[
    "floor_plan",
    "ceiling_plan",
    "elevation",
    "section",
    "furniture",
    "lighting",
    "other",
]
ReviewStatus = Literal["engine_synthetic", "engineer_reviewed", "unreviewed"]


class Point2(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: Decimal
    y: Decimal


class TextSpan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    x_pt: float
    y_pt: float
    size_pt: float | None = None


class VectorSegment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x1_pt: float
    y1_pt: float
    x2_pt: float
    y2_pt: float
    source: Literal["vector", "raster"] = "vector"


class DimensionAnnotation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    value_m: Decimal
    x_pt: float
    y_pt: float
    unit: str = "m"


class ScaleResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    meters_per_point: Decimal | None
    source: str
    conflicts: list[str] = Field(default_factory=list)
    complete: bool = False


class OpeningGeom(BaseModel):
    model_config = ConfigDict(extra="forbid")

    opening_id: str
    kind: Literal["door", "window", "unknown"]
    width_m: Decimal | None
    height_m: Decimal | None
    area_m2: Decimal | None
    wall_id: str | None = None
    evidence: str


class WallGeom(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wall_id: str
    length_m: Decimal | None
    thickness_m: Decimal | None
    height_m: Decimal | None
    area_m2: Decimal | None
    start: Point2 | None = None
    end: Point2 | None = None
    evidence: str


class RoomGeom(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_id: str
    name: str
    space_key: str
    page_index: int
    page_class: PageClass
    polygon_m: list[Point2] = Field(default_factory=list)
    floor_area_m2: Decimal | None = None
    ceiling_area_m2: Decimal | None = None
    perimeter_m: Decimal | None = None
    wall_thickness_m: Decimal | None = None
    elevation_m: Decimal | None = None
    walls: list[WallGeom] = Field(default_factory=list)
    openings: list[OpeningGeom] = Field(default_factory=list)
    source_evidence: list[str] = Field(default_factory=list)


class SymbolHit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol_id: str
    kind: str
    x_pt: float
    y_pt: float
    evidence: str


class QuantityDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    unit: str
    value: Decimal | None
    kind: ObservationKind
    basis: str
    space_key: str | None = None


class CanonicalDrawing(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.0.0"
    marker: str = "SYNTHETIC"
    drawing_id: str
    coordinate_system: str = "pdf_user_space_then_metres"
    drawing_unit: str = "pt"
    world_unit: str = "m"
    extraction_mode: Literal["vector", "raster", "hybrid"] = "vector"
    pdf_backend: str
    review_status: ReviewStatus = "unreviewed"
    reviewer: str | None = None
    scale: ScaleResult
    page_classes: dict[int, PageClass] = Field(default_factory=dict)
    rooms: list[RoomGeom] = Field(default_factory=list)
    symbols: list[SymbolHit] = Field(default_factory=list)
    quantities: list[QuantityDraft] = Field(default_factory=list)
    overlay_path: str | None = None
    conflicts: list[str] = Field(default_factory=list)
    incomplete: list[str] = Field(default_factory=list)
    verified: bool = False
    notes: str = ""
