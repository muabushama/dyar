"""Certificate computation output. verified is never True for incomplete records."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.finance.lines import LineComputation
from dyar_ai_engine.finance.traces import CalculationTrace


class Mismatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field: str
    computed: str | None
    reference: str | None
    detail: str = ""


class CertificateResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    certificate_id: str
    currency: str
    review_status: str
    lines: list[LineComputation]
    contracted_total: Decimal | None
    executed_this_period: Decimal | None
    material_total: Decimal | None
    labor_total: Decimal | None
    fees_total: Decimal | None
    variations_total: Decimal | None
    additional_works_total: Decimal | None
    returns_total: Decimal | None
    negative_adjustments_total: Decimal | None
    discounts_total: Decimal | None
    deductions_total: Decimal | None
    previous_certificates_total: Decimal | None
    gross: Decimal | None
    net_this_certificate: Decimal | None
    paid: Decimal | None
    remaining_balance: Decimal | None
    category_totals: dict[str, Decimal] = Field(default_factory=dict)
    traces: list[CalculationTrace] = Field(default_factory=list)
    mismatches: list[Mismatch] = Field(default_factory=list)
    incomplete_ids: list[str] = Field(default_factory=list)
    pending_approvals: list[str] = Field(default_factory=list)
    verified: bool = False
    internally_consistent: bool = False
    overpayment: bool = False
    synthetic: bool = True
    notes: str = ""
