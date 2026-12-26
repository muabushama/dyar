"""Provenance for every numeric claim: measured, predicted, or actual."""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from dyar_ai_engine.money import parse_money


class ObservationKind(StrEnum):
    MEASURED = "measured"
    PREDICTED = "predicted"
    ACTUAL = "actual"


class Provenance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: ObservationKind
    source_uri: str = Field(min_length=1)
    recorded_at: datetime
    recorder: str = "dyar-ai-engine"
    notes: str | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)

    @field_validator("source_uri")
    @classmethod
    def source_uri_not_blank(cls, value: str) -> str:
        text = value.strip()
        if not text:
            raise ValueError("provenance source_uri is required")
        return text


class QuantityRecord(BaseModel):
    """A quantity that may be missing. Missing is not zero."""

    model_config = ConfigDict(extra="forbid")

    description: str
    unit: str
    value: Decimal | None
    provenance: Provenance

    @field_validator("value", mode="before")
    @classmethod
    def reject_float_quantity(cls, value: Any) -> Any:
        if isinstance(value, float):
            raise ValueError("IEEE-754 float is not allowed for quantities")
        if isinstance(value, str):
            return Decimal(value)
        return value


class MoneyRecord(BaseModel):
    """A monetary amount that may be missing. Missing is not zero."""

    model_config = ConfigDict(extra="forbid")

    description: str
    currency: str = "EGP"
    amount: Decimal | None
    provenance: Provenance

    @field_validator("amount", mode="before")
    @classmethod
    def parse_optional_amount(cls, value: Any) -> Any:
        if value is None:
            return None
        return parse_money(value)


def utcnow() -> datetime:
    return datetime.now(tz=UTC)


def synthetic_provenance(
    kind: ObservationKind,
    source_uri: str,
    *,
    notes: str = "SYNTHETIC fixture — not production data",
) -> Provenance:
    return Provenance(
        kind=kind,
        source_uri=source_uri,
        recorded_at=utcnow(),
        notes=notes,
    )
