from decimal import Decimal

import pytest

from dyar_ai_engine.schema.values import Presence, parse_observed


def test_missing_unknown_na_zero_present_are_distinct() -> None:
    assert parse_observed(None).presence is Presence.MISSING
    assert parse_observed("").presence is Presence.MISSING
    assert parse_observed("N/A").presence is Presence.NOT_APPLICABLE
    assert parse_observed("لا ينطبق").presence is Presence.NOT_APPLICABLE
    assert parse_observed("unknown").presence is Presence.UNKNOWN
    assert parse_observed("غير معروف").presence is Presence.UNKNOWN
    assert parse_observed(0).presence is Presence.ZERO
    assert parse_observed("0").value == Decimal("0")
    present = parse_observed("20")
    assert present.presence is Presence.PRESENT
    assert present.value == Decimal("20")
    assert present.original == "20"


def test_float_rejected() -> None:
    with pytest.raises(ValueError, match="IEEE-754"):
        parse_observed(1.5)


def test_missing_is_not_zero() -> None:
    missing = parse_observed(None)
    assert missing.value is None
    assert missing.presence is not Presence.ZERO
