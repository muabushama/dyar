"""Phase 1 canonical tables. Engine-local; not the ERP schema."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.schema.source import SourceRef
from dyar_ai_engine.schema.values import ObservedDecimal

Stage = Literal["pre_construction", "post_construction"]
Allocation = Literal["room", "project_scope", "unallocated"]
SplitLabel = Literal["development", "holdout", "duplicate"]

CANONICAL_TABLES: tuple[str, ...] = (
    "projects",
    "documents",
    "drawing_pages",
    "rooms",
    "room_dimensions",
    "openings",
    "materials",
    "design_features",
    "boq_catalog",
    "contracted_quantities",
    "executed_quantities",
    "price_history",
    "variations",
    "payment_certificates",
    "payments",
)


class _Row(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProjectRow(_Row):
    anon_id: str
    relative_path: str
    split: SplitLabel
    complete: bool
    duplicate_of: str | None = None
    has_post_construction_docs: bool = False


class DocumentRow(_Row):
    document_id: str
    anon_id: str
    role: str
    original_name: str
    mime_type: str
    sha256: str
    size: int
    post_construction: bool
    split: SplitLabel
    source: SourceRef


class DrawingPageRow(_Row):
    page_id: str
    document_id: str
    anon_id: str
    page_index: int
    width_pt: float | None = None
    height_pt: float | None = None
    split: SplitLabel
    source: SourceRef


class RoomRow(_Row):
    room_id: str
    anon_id: str
    name_original: str
    name_normalized: str
    split: SplitLabel
    source: SourceRef


class RoomDimensionRow(_Row):
    dimension_id: str
    room_id: str
    anon_id: str
    length: ObservedDecimal
    width: ObservedDecimal
    height: ObservedDecimal
    unit: str
    unit_original: str
    split: SplitLabel
    source: SourceRef


class OpeningRow(_Row):
    opening_id: str
    room_id: str
    anon_id: str
    kind_original: str
    kind_normalized: str
    width: ObservedDecimal
    height: ObservedDecimal
    unit: str
    split: SplitLabel
    source: SourceRef


class MaterialRow(_Row):
    material_id: str
    anon_id: str
    family: str
    spec: str
    description_original: str
    description_normalized: str
    unit: str
    unit_original: str
    catalog_key: str
    split: SplitLabel
    source: SourceRef


class DesignFeatureRow(_Row):
    feature_id: str
    anon_id: str
    room_id: str | None = None
    family: str
    notes_original: str
    split: SplitLabel
    source: SourceRef


class BoqCatalogRow(_Row):
    catalog_key: str
    family: str
    spec: str
    description_normalized: str
    unit: str
    match_status: Literal["synthetic", "unmatched"] = "unmatched"


class ContractedQuantityRow(_Row):
    line_id: str
    anon_id: str
    catalog_key: str
    room_id: str | None = None
    quantity: ObservedDecimal
    allocation: Allocation
    stage: Stage = "pre_construction"
    split: SplitLabel
    source: SourceRef


class ExecutedQuantityRow(_Row):
    line_id: str
    anon_id: str
    catalog_key: str
    room_id: str | None = None
    quantity: ObservedDecimal
    allocation: Allocation
    stage: Stage = "post_construction"
    split: SplitLabel
    source: SourceRef


class PriceHistoryRow(_Row):
    price_id: str
    anon_id: str
    catalog_key: str
    amount: ObservedDecimal
    currency: str = "EGP"
    price_date_original: str | None = None
    split: SplitLabel
    source: SourceRef


class VariationRow(_Row):
    variation_id: str
    anon_id: str
    description_original: str
    quantity: ObservedDecimal
    amount: ObservedDecimal
    split: SplitLabel
    source: SourceRef


class PaymentCertificateRow(_Row):
    certificate_id: str
    anon_id: str
    document_id: str
    total: ObservedDecimal
    split: SplitLabel
    source: SourceRef


class PaymentRow(_Row):
    payment_id: str
    certificate_id: str
    anon_id: str
    amount: ObservedDecimal
    split: SplitLabel
    source: SourceRef


class ReconciliationRow(_Row):
    anon_id: str
    catalog_key: str
    contracted: ObservedDecimal
    executed: ObservedDecimal
    status: Literal["both", "contracted_only", "executed_only"]
    notes: str = Field(default="")
