"""Saved estimate record. Unknown values are None and are never replaced by zero."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

BANNER = "مستخلص متوقع — غير معتمد للصرف"

Inclusion = Literal["required", "optional", "confirm", "unsupported", "excluded"]


class EstimatorError(ValueError):
    """Message is Arabic, safe to show, and never contains a path."""


class HistoricalRange(BaseModel):
    """Spread of the same item across other projects. Not a confidence interval."""

    model_config = ConfigDict(extra="forbid")

    projects: int
    low: Decimal
    high: Decimal


class EstimateLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_id: str
    item_code: str
    description: str
    category: str
    unit: str
    quantity: Decimal | None = None
    quantity_method: str = "unknown"
    material_cost: Decimal | None = None
    labor_cost: Decimal | None = None
    unit_rate: Decimal | None = None
    rate_source: str = "unknown"
    inclusion: Inclusion = "required"
    evidence: list[str] = Field(default_factory=list)
    quantity_range: HistoricalRange | None = None
    rate_range: HistoricalRange | None = None
    raw_quantity: Decimal | None = None
    raw_unit_rate: Decimal | None = None
    added_by_user: bool = False
    price_reference: str | None = None
    corrected_fields: list[str] = Field(default_factory=list)
    reviewed: bool = False

    # Derived by calc.recalculate; never edited directly.
    line_value: Decimal | None = None
    material_value: Decimal | None = None
    labor_value: Decimal | None = None
    unexplained_unit_cost: Decimal | None = None
    flags: list[str] = Field(default_factory=list)
    review_status: Literal["ok", "review", "unresolved"] = "unresolved"


class CategoryTotal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: str
    priced_total: Decimal | None
    priced_items: int
    unresolved_items: int
    incomplete_items: int = 0
    split_missing_items: int = 0

    @property
    def complete(self) -> bool:
        """True only when every required line has a total and a material/labour split."""
        return (
            self.priced_items > 0
            and self.unresolved_items == 0
            and self.incomplete_items == 0
            and self.split_missing_items == 0
        )

    @property
    def totals_complete(self) -> bool:
        return self.priced_items > 0 and self.unresolved_items == 0


class Totals(BaseModel):
    model_config = ConfigDict(extra="forbid")

    categories: list[CategoryTotal] = Field(default_factory=list)
    project_total: Decimal | None = None
    complete: bool = False
    required_items: int = 0
    priced_items: int = 0
    unresolved_items: int = 0
    material_total: Decimal | None = None
    material_items: int = 0
    labor_total: Decimal | None = None
    labor_items: int = 0


class SourceDocument(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["info", "drawing", "design", "spec", "price_book"]
    display_name: str
    stored_name: str
    sha256: str
    size: int
    pages: int | None = None
    pages_read: int | None = None


class AreaReading(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["indoor", "outdoor", "roof"]
    value_m2: Decimal
    document: str


class RoomReading(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    document: str


class VisualRoom(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    pages: list[int]
    present: list[str]
    uncertain: list[str]
    from_document: bool


class VisualStatus(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document: str
    renders: int
    analysed: int
    rooms: list[VisualRoom] = Field(default_factory=list)
    present: dict[str, list[int]] = Field(default_factory=dict)

    @property
    def complete(self) -> bool:
        return self.renders > 0 and self.analysed == self.renders


class DocumentAnalysis(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_type: str | None = None
    room_types: list[str] = Field(default_factory=list)
    rooms: list[RoomReading] = Field(default_factory=list)
    areas: list[AreaReading] = Field(default_factory=list)
    dimensions: list[RoomReading] = Field(default_factory=list)
    printed_scale: Decimal | None = None
    finishes: dict[str, list[str]] = Field(default_factory=dict)
    visual: list[VisualStatus] = Field(default_factory=list)
    missing: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class StrategyRecord(BaseModel):
    """What produced the numbers, so a run can be traced to exact artifacts."""

    model_config = ConfigDict(extra="forbid")

    name: str
    version: str
    provider: str
    pipeline: str | None
    config_sha256: str
    data_version: str
    artifacts: dict[str, str] = Field(default_factory=dict)
    trained_models: list[str] = Field(default_factory=list)
    methods: list[str] = Field(default_factory=list)
    engine_version: str


class Estimate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.0.0"
    run_id: str
    created_at: str
    project_name: str
    synthetic: bool = False
    strategy: StrategyRecord
    documents: list[SourceDocument] = Field(default_factory=list)
    analysis: DocumentAnalysis = Field(default_factory=DocumentAnalysis)
    excluded_project: str | None = None
    lines: list[EstimateLine] = Field(default_factory=list)
    totals: Totals = Field(default_factory=Totals)
    price_book: dict[str, int] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)
    revision: int = 0
    banner: str = BANNER
