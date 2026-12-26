"""Numeric presence. Zero, missing, unknown, and N/A are distinct."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, model_validator

_NA_TOKENS = frozenset({"n/a", "na", "n.a.", "لا ينطبق", "غير منطبق"})
_UNKNOWN_TOKENS = frozenset({"unknown", "?", "??", "غير معروف", "غير محدد", "unk"})


class Presence(StrEnum):
    PRESENT = "present"
    ZERO = "zero"
    MISSING = "missing"
    UNKNOWN = "unknown"
    NOT_APPLICABLE = "na"


class ObservedDecimal(BaseModel):
    """A Decimal that may be explicitly zero, missing, unknown, or N/A."""

    model_config = ConfigDict(extra="forbid")

    presence: Presence
    value: Decimal | None = None
    original: str | None = None

    @model_validator(mode="after")
    def _consistent(self) -> ObservedDecimal:
        if self.presence is Presence.ZERO:
            if self.value != Decimal("0"):
                raise ValueError("presence=zero requires value 0")
        elif self.presence is Presence.PRESENT:
            if self.value is None:
                raise ValueError("presence=present requires a value")
            if self.value == Decimal("0"):
                raise ValueError("explicit zero must use presence=zero")
        elif self.value is not None:
            raise ValueError(f"presence={self.presence} must not carry a numeric value")
        return self


def parse_observed(raw: object) -> ObservedDecimal:
    """Map a cell to presence+value. Empty is missing, never zero."""
    if raw is None:
        return ObservedDecimal(presence=Presence.MISSING, original=None)
    if isinstance(raw, bool):
        return ObservedDecimal(presence=Presence.UNKNOWN, original=str(raw))
    if isinstance(raw, float):
        raise ValueError("IEEE-754 float is not allowed for observed numbers")
    if isinstance(raw, Decimal):
        original = format(raw, "f")
        if raw == 0:
            return ObservedDecimal(presence=Presence.ZERO, value=Decimal("0"), original=original)
        return ObservedDecimal(presence=Presence.PRESENT, value=raw, original=original)
    if isinstance(raw, int):
        if raw == 0:
            return ObservedDecimal(presence=Presence.ZERO, value=Decimal("0"), original="0")
        return ObservedDecimal(
            presence=Presence.PRESENT, value=Decimal(raw), original=str(raw)
        )
    text = str(raw).strip()
    if not text:
        return ObservedDecimal(presence=Presence.MISSING, original="")
    lowered = text.casefold()
    if lowered in _NA_TOKENS:
        return ObservedDecimal(presence=Presence.NOT_APPLICABLE, original=text)
    if lowered in _UNKNOWN_TOKENS:
        return ObservedDecimal(presence=Presence.UNKNOWN, original=text)
    if text.startswith("="):
        return ObservedDecimal(presence=Presence.UNKNOWN, original=text)
    try:
        number = Decimal(text)
    except InvalidOperation:
        return ObservedDecimal(presence=Presence.UNKNOWN, original=text)
    if not number.is_finite():
        return ObservedDecimal(presence=Presence.UNKNOWN, original=text)
    if number == 0:
        return ObservedDecimal(presence=Presence.ZERO, value=Decimal("0"), original=text)
    return ObservedDecimal(presence=Presence.PRESENT, value=number, original=text)


def observed_dump(value: ObservedDecimal) -> dict[str, Any]:
    payload = value.model_dump(mode="json")
    if payload["value"] is not None:
        payload["value"] = str(value.value)
    return payload
