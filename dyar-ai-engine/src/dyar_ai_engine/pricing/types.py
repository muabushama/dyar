"""Price-book rows and quotes. Cost fields stay separate from selling/contract rates."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

from dyar_ai_engine.money import MoneyError, parse_money

ApprovalStatus = Literal["draft", "approved", "superseded"]
MatchKind = Literal[
    "exact_approved",
    "approved_equivalent",
    "historical_comparable",
    "unknown_manual",
]
PricingModeLookup = Literal["new_project", "historical_eval"]


def _optional_money(value: Any) -> Any:
    if value is None or value == "":
        return None
    if isinstance(value, float):
        raise MoneyError("IEEE-754 float is not allowed for prices")
    return parse_money(value)


OptionalMoney = Annotated[Decimal | None, BeforeValidator(_optional_money)]


class PriceEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entry_id: str
    item_code: str
    spec: str
    brand: str | None = None
    unit: str
    material_cost: OptionalMoney = None
    labor_cost: OptionalMoney = None
    selling_rate: OptionalMoney = None
    contractual_rate: OptionalMoney = None
    supplier: str | None = None
    effective_date: date
    currency: str = "EGP"
    source: str
    approval_status: ApprovalStatus
    project_anon_id: str | None = None
    split: str | None = None
    equivalent_spec: str | None = None
    stale_after_days: int | None = None
    marker: str = "SYNTHETIC"


class QuoteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str
    item_code: str
    spec: str
    unit: str
    as_of: date
    mode: PricingModeLookup = "new_project"
    prediction_cutoff: date | None = None
    equivalent_spec: str | None = None
    currency: str = "EGP"


class PriceQuote(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str
    match: MatchKind
    entry_id: str | None = None
    item_code: str
    spec: str
    unit: str
    material_cost: OptionalMoney = None
    labor_cost: OptionalMoney = None
    selling_rate: OptionalMoney = None
    contractual_rate: OptionalMoney = None
    currency: str = "EGP"
    effective_date: date | None = None
    source: str | None = None
    stale: bool = False
    missing_fields: list[str] = Field(default_factory=list)
    needs_manual: bool = False
    notes: str = ""


class AuditEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    audit_id: int
    entry_id: str
    action: str
    actor: str
    source_uri: str
    recorded_at: str
