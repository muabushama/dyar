from decimal import Decimal

import pytest

from dyar_ai_engine.money import MoneyError, money_add, money_mul, money_sub, parse_money


def test_parse_decimal_string() -> None:
    assert parse_money("12.50") == Decimal("12.50")


def test_reject_float() -> None:
    with pytest.raises(MoneyError, match="IEEE-754"):
        parse_money(1.25)


def test_missing_is_not_zero() -> None:
    with pytest.raises(MoneyError, match="missing"):
        parse_money(None)
    with pytest.raises(MoneyError, match="missing"):
        parse_money("  ")


def test_add_decimals() -> None:
    assert money_add(Decimal("10.10"), Decimal("0.20")) == Decimal("10.30")
    assert money_sub(Decimal("10.30"), Decimal("0.20")) == Decimal("10.10")
    assert money_mul(Decimal("2"), Decimal("3.5")) == Decimal("7.0")
