"""Canonical interior-design vision JSON. Appearance is not a verified spec."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.provenance import ObservationKind

FeatureFamily = Literal[
    "floor_finish",
    "wall_finish",
    "decorative_panel",
    "wall_molding",
    "gypsum_board",
    "ceiling_design",
    "lighting_type",
    "mirror",
    "door",
    "furniture",
    "builtin_carpentry",
    "bathroom_fixture",
    "kitchen_cabinet",
    "glass_partition",
]

AppearanceStatus = Literal["visible", "not_visible", "uncertain"]
SpecStatus = Literal["unverified", "verified_from_spec", "conflict"]
ReviewStatus = Literal["engine_synthetic", "engineer_reviewed", "unreviewed"]
UncertaintyBand = Literal["low", "medium", "high"]
SectionClass = Literal["perspective", "elevation", "detail", "other"]
FEATURE_FAMILIES: tuple[FeatureFamily, ...] = (
    "floor_finish",
    "wall_finish",
    "decorative_panel",
    "wall_molding",
    "gypsum_board",
    "ceiling_design",
    "lighting_type",
    "mirror",
    "door",
    "furniture",
    "builtin_carpentry",
    "bathroom_fixture",
    "kitchen_cabinet",
    "glass_partition",
)


class RenderView(BaseModel):
    model_config = ConfigDict(extra="forbid")

    view_id: str
    page_index: int
    room_key: str
    section: SectionClass
    ahash: int
    mean_bgr: tuple[int, int, int] = (0, 0, 0)
    duplicate_of: str | None = None
    artifact_path: str | None = None
    caption_text: str = ""
    color_mood: str | None = None
    evidence: list[str] = Field(default_factory=list)


class RoomVision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_key: str
    page_indexes: list[int] = Field(default_factory=list)
    view_ids: list[str] = Field(default_factory=list)
    section: SectionClass = "other"


class DesignFeature(BaseModel):
    model_config = ConfigDict(extra="forbid")

    feature_id: str
    room_key: str
    family: FeatureFamily
    appearance: str | None = None
    appearance_status: AppearanceStatus = "uncertain"
    spec_status: SpecStatus = "unverified"
    in_contract_scope: bool | None = None
    kind: ObservationKind
    uncertainty: UncertaintyBand
    evidence: list[str] = Field(default_factory=list)
    view_ids: list[str] = Field(default_factory=list)
    review_status: ReviewStatus = "unreviewed"
    source_uri: str


class Metrics(BaseModel):
    model_config = ConfigDict(extra="forbid")

    precision: str
    recall: str
    true_positives: int
    false_positives: int
    false_negatives: int


class CanonicalDesignVision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.0.0"
    marker: str = "SYNTHETIC"
    document_id: str
    pdf_backend: str
    renderer: str = "embedded_images"
    remote_api: bool = False
    training: bool = False
    review_status: ReviewStatus = "unreviewed"
    reviewer: str | None = None
    rooms: list[RoomVision] = Field(default_factory=list)
    views: list[RenderView] = Field(default_factory=list)
    features: list[DesignFeature] = Field(default_factory=list)
    duplicates_merged: int = 0
    conflicts: list[str] = Field(default_factory=list)
    incomplete: list[str] = Field(default_factory=list)
    metrics: Metrics | None = None
    artifact_dir: str | None = None
    verified: bool = False
    notes: str = ""
