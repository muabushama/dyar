"""Structured financial inputs. Floats are rejected. Missing stays missing."""

from __future__ import annotations

from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator

from dyar_ai_engine.money import MoneyError, parse_money

ReviewStatus = Literal["engine_synthetic", "accountant_reviewed", "unreviewed"]
QuantityScope = Literal["this_period", "cumulative"]
DiscountKind = Literal["amount", "percent"]
FeeBase = Literal[
    "executed_this_period",
    "executed_after_discount",
    "contracted_total",
]


class PricingMode(StrEnum):
    SUPPLY_ONLY = "supply_only"
    INSTALLATION_ONLY = "installation_only"
    SUPPLY_AND_INSTALL = "supply_and_install"
    LUMP_SUM = "lump_sum"
    PERCENTAGE_FEE = "percentage_fee"


class AdjustmentKind(StrEnum):
    APPROVED_VARIATION = "approved_variation"
    ADDITIONAL_WORK = "additional_work"
    NEGATIVE_ADJUSTMENT = "negative_adjustment"
    RETURN = "return"
    DISCOUNT = "discount"
    SUPERVISION_FEE = "supervision_fee"


def _optional_decimal(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    if isinstance(value, float):
        raise MoneyError("IEEE-754 float is not allowed for money")
    return parse_money(value)


OptionalDec = Annotated[Decimal | None, BeforeValidator(_optional_decimal)]


class FinanceLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_id: str
    description: str
    category: str = "uncategorized"
    pricing_mode: PricingMode
    quantity: OptionalDec = None
    previous_quantity: OptionalDec = None
    unit: str | None = None
    unit_rate: OptionalDec = None
    supply_rate: OptionalDec = None
    install_rate: OptionalDec = None
    material_amount: OptionalDec = None
    labor_amount: OptionalDec = None
    lump_amount: OptionalDec = None
    percent: OptionalDec = None
    fee_base: FeeBase | None = None
    line_discount: OptionalDec = None
    line_discount_kind: DiscountKind = "amount"


class FinanceAdjustment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    adjustment_id: str
    kind: AdjustmentKind
    amount: OptionalDec = None
    percent: OptionalDec = None
    fee_base: FeeBase | None = None
    discount_kind: DiscountKind = "amount"
    approved: bool = False
    description: str = ""


class PreviousCertificate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    certificate_id: str
    net: OptionalDec = None


class FinancePayment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    payment_id: str
    amount: OptionalDec = None


class FinanceReference(BaseModel):
    """Reviewed historical totals to reconcile against. All optional."""

    model_config = ConfigDict(extra="forbid")

    contracted_total: OptionalDec = None
    executed_this_period: OptionalDec = None
    category_totals: dict[str, Decimal] = Field(default_factory=dict)
    deductions: OptionalDec = None
    net_this_certificate: OptionalDec = None
    remaining_balance: OptionalDec = None
    paid: OptionalDec = None

    @field_validator("category_totals", mode="before")
    @classmethod
    def _parse_category_totals(cls, value: Any) -> dict[str, Decimal]:
        if not value:
            return {}
        if not isinstance(value, dict):
            raise TypeError("category_totals must be an object")
        parsed: dict[str, Decimal] = {}
        for key, raw in value.items():
            amount = _optional_decimal(raw)
            if amount is None:
                raise MoneyError(f"category_totals.{key} is missing")
            parsed[str(key)] = amount
        return parsed


class FinanceCertificate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.0.0"
    marker: str = "SYNTHETIC"
    certificate_id: str
    currency: str = "EGP"
    quantity_scope: QuantityScope = "this_period"
    review_status: ReviewStatus = "unreviewed"
    reviewer: str | None = None
    lines: list[FinanceLine]
    contracted_lines: list[FinanceLine] = Field(default_factory=list)
    adjustments: list[FinanceAdjustment] = Field(default_factory=list)
    previous_certificates: list[PreviousCertificate] = Field(default_factory=list)
    payments: list[FinancePayment] = Field(default_factory=list)
    reference: FinanceReference = Field(default_factory=FinanceReference)
    notes: str = ""
