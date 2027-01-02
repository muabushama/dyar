"""Structured prediction result. Unknown stays unknown."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.mvp.vision_semantic import VisionEvidence

QtyMethod = Literal[
    "verified_measurement",
    "engineering_calculation",
    "historical_retrieval",
    "qty_per_area",
    "qty_per_room",
    "similar_project",
    "knn",
    "trained_model",
    "unknown",
]
RateSource = Literal[
    "approved_price_book",
    "historical_reference",
    "unknown",
]
ReviewStatus = Literal["ok", "review", "unresolved"]
InclusionStatus = Literal["required", "optional", "confirm", "unsupported"]


class PredictedLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_code: str
    description_ar: str
    category: str
    unit: str
    quantity: Decimal | None = None
    quantity_method: QtyMethod = "unknown"
    material_cost: Decimal | None = None
    labor_cost: Decimal | None = None
    unit_rate: Decimal | None = None
    unit_rate_source: RateSource = "unknown"
    line_total: Decimal | None = None
    evidence: list[str] = Field(default_factory=list)
    review_status: ReviewStatus = "unresolved"
    missing: list[str] = Field(default_factory=list)
    total_complete: bool = False
    inclusion: InclusionStatus = "required"


class PredictionResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str
    target_anon_id: str | None = None
    holdout_excluded: bool = True
    synthetic: bool = False
    lines: list[PredictedLine] = Field(default_factory=list)
    category_totals: dict[str, Decimal | None] = Field(default_factory=dict)
    project_total: Decimal | None = None
    project_total_complete: bool = False
    missing_information: list[str] = Field(default_factory=list)
    price_assumption: str = "historical_reference_undated"
    models_trained: list[str] = Field(default_factory=list)
    baselines_used: list[str] = Field(default_factory=list)
    sources_checked: list[str] = Field(default_factory=list)
    training: bool = False
    pipeline: str = "v2"
    visual_evidence: VisionEvidence | None = None
    banner: str = "مستخلص متوقع — غير معتمد للصرف"
