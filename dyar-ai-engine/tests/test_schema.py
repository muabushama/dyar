from decimal import Decimal

import pytest
from pydantic import ValidationError

from dyar_ai_engine.provenance import ObservationKind, synthetic_provenance
from dyar_ai_engine.schema import BoqLineDraft, CatalogItem, EngineRun


def test_unmatched_catalog_item_has_no_price() -> None:
    item = CatalogItem(sku="SYN-UNKNOWN", description="SYNTHETIC unmatched", unit="m2")
    assert item.match_status == "unmatched"
    assert "price" not in item.model_dump()


def test_boq_draft_keeps_missing_quantity() -> None:
    line = BoqLineDraft(
        line_id="SYN-L03",
        project_code="SYNTH-VILLA-001",
        room="Kitchen",
        description="SYNTHETIC wall paint",
        unit="m2",
        quantity=None,
        measurement_basis="not measured in fixture",
        provenance=synthetic_provenance(ObservationKind.PREDICTED, "synthetic://SYN-L03"),
    )
    assert line.quantity is None
    assert line.observation_kind is ObservationKind.PREDICTED


def test_engine_run_rejects_unknown_part() -> None:
    with pytest.raises(ValueError, match="Unknown engine part"):
        EngineRun(run_id="r1", part="not_a_part", status="planned")


def test_measured_line_decimal() -> None:
    line = BoqLineDraft(
        line_id="SYN-L01",
        project_code="SYNTH-VILLA-001",
        room="Living",
        description="SYNTHETIC ceramic floor tile 60x60",
        unit="m2",
        quantity=Decimal("20"),
        product_sku="SYN-TILE-6060",
        measurement_basis="synthetic polygon area",
        provenance=synthetic_provenance(ObservationKind.MEASURED, "synthetic://SYN-L01"),
    )
    assert line.product_sku == "SYN-TILE-6060"


def test_extra_fields_forbidden() -> None:
    with pytest.raises(ValidationError):
        CatalogItem(sku="x", description="x", unit="m2", unit_price="1")
