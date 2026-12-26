from decimal import Decimal

import pytest
from pydantic import ValidationError

from dyar_ai_engine.provenance import (
    MoneyRecord,
    ObservationKind,
    QuantityRecord,
    synthetic_provenance,
)


def test_kinds_are_distinct() -> None:
    assert ObservationKind.MEASURED != ObservationKind.PREDICTED
    assert ObservationKind.PREDICTED != ObservationKind.ACTUAL


def test_quantity_may_be_missing() -> None:
    record = QuantityRecord(
        description="SYNTHETIC wall paint",
        unit="m2",
        value=None,
        provenance=synthetic_provenance(ObservationKind.PREDICTED, "synthetic://missing"),
    )
    assert record.value is None


def test_quantity_rejects_float() -> None:
    with pytest.raises(ValidationError):
        QuantityRecord(
            description="bad",
            unit="m2",
            value=1.5,
            provenance=synthetic_provenance(ObservationKind.MEASURED, "synthetic://float"),
        )


def test_money_missing_is_not_zero() -> None:
    record = MoneyRecord(
        description="SYNTHETIC payment not provided",
        amount=None,
        provenance=synthetic_provenance(ObservationKind.ACTUAL, "synthetic://no-payment"),
    )
    assert record.amount is None
    with pytest.raises(ValidationError):
        MoneyRecord(
            description="float money",
            amount=10.0,
            provenance=synthetic_provenance(ObservationKind.ACTUAL, "synthetic://float-money"),
        )


def test_measured_quantity_decimal() -> None:
    record = QuantityRecord(
        description="SYNTHETIC tile",
        unit="m2",
        value=Decimal("20"),
        provenance=synthetic_provenance(ObservationKind.MEASURED, "synthetic://tile"),
    )
    assert record.provenance.kind is ObservationKind.MEASURED
    assert record.value == Decimal("20")
