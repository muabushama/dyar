"""Exact money helpers. IEEE-754 floats are rejected."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation

_MONEY_INVALID = "Invalid monetary value"


class MoneyError(ValueError):
    """Raised when a monetary value is missing, fabricated, or inexact."""


def parse_money(value: object) -> Decimal:
    """Parse money as Decimal. Missing values stay missing; never coerce to 0."""
    if value is None:
        raise MoneyError("money is missing; do not substitute zero")
    if isinstance(value, float):
        raise MoneyError("IEEE-754 float is not allowed for money")
    if isinstance(value, Decimal):
        return _validate(value)
    if isinstance(value, bool):
        raise MoneyError(_MONEY_INVALID)
    if isinstance(value, int):
        return _validate(Decimal(value))
    if isinstance(value, str):
        text = value.strip()
        if not text:
            raise MoneyError("money is missing; do not substitute zero")
        try:
            return _validate(Decimal(text))
        except InvalidOperation as exc:
            raise MoneyError(_MONEY_INVALID) from exc
    raise MoneyError(_MONEY_INVALID)


def _validate(amount: Decimal) -> Decimal:
    if not amount.is_finite():
        raise MoneyError(_MONEY_INVALID)
    return amount


def money_add(left: Decimal, right: Decimal) -> Decimal:
    return parse_money(left) + parse_money(right)


def money_sub(left: Decimal, right: Decimal) -> Decimal:
    return parse_money(left) - parse_money(right)


def money_mul(left: Decimal, right: Decimal) -> Decimal:
    return parse_money(left) * parse_money(right)
