"""Explicit money rounding. Not an accounting-policy approval."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from dyar_ai_engine.money import parse_money

MONEY_QUANTUM = Decimal("0.01")
PERCENT_QUANTUM = Decimal("0.0001")
ROUNDING_MODE = ROUND_HALF_UP
ROUNDING_NAME = "ROUND_HALF_UP"


def quantize_money(amount: Decimal) -> Decimal:
    """Commercial 2-decimal quantization. Pending owner/accountant approval (R-ROUND-1)."""
    return parse_money(amount).quantize(MONEY_QUANTUM, rounding=ROUNDING_MODE)


def quantize_percent(amount: Decimal) -> Decimal:
    return parse_money(amount).quantize(PERCENT_QUANTUM, rounding=ROUNDING_MODE)


def money_text(amount: Decimal | None) -> str | None:
    if amount is None:
        return None
    quantized = quantize_money(amount)
    return format(quantized, "f")
