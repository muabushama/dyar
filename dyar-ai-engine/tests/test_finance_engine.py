from decimal import Decimal
from pathlib import Path

import pytest

from dyar_ai_engine.finance.certificate import compute_certificate
from dyar_ai_engine.finance.engine import (
    assert_not_verified_if_incomplete,
    load_packaged_golden,
    run_certificate,
    run_synthetic_goldens,
)
from dyar_ai_engine.finance.errors import DoubleCountError, IncompleteRecordError
from dyar_ai_engine.finance.lines import compute_works_line
from dyar_ai_engine.finance.types import FinanceLine, PricingMode
from dyar_ai_engine.money import MoneyError


def test_complete_golden_reconciles_exactly() -> None:
    result = run_certificate(load_packaged_golden("complete.json"))
    assert result.verified is True
    assert result.incomplete_ids == []
    assert result.mismatches == []
    assert result.executed_this_period == Decimal("3950.00")
    assert result.contracted_total == Decimal("4100.00")
    assert result.fees_total == Decimal("197.50")
    assert result.deductions_total == Decimal("175.00")
    assert result.net_this_certificate == Decimal("4422.50")
    assert result.previous_certificates_total == Decimal("1000.00")
    assert result.paid == Decimal("2000.00")
    assert result.remaining_balance == Decimal("2422.50")
    assert result.category_totals["finishes"] == Decimal("2450.00")
    assert result.category_totals["openings"] == Decimal("1500.00")
    ceramic = next(row for row in result.lines if row.line_id == "L1")
    assert ceramic.material_amount == Decimal("1600.00")
    assert ceramic.labor_amount == Decimal("400.00")
    assert all(line.trace.expression for line in result.lines)
    assert all(trace.result_id for trace in result.traces)


def test_this_period_does_not_subtract_previous_from_net() -> None:
    result = run_certificate(load_packaged_golden("complete.json"))
    assert result.net_this_certificate == result.gross
    assert result.previous_certificates_total != Decimal("0")


def test_accountant_reviewed_synthetic_golden() -> None:
    result = run_certificate(load_packaged_golden("accountant_reviewed.json"))
    assert result.review_status == "accountant_reviewed"
    assert result.verified is True
    assert result.synthetic is True


def test_incomplete_is_never_verified() -> None:
    result = run_certificate(load_packaged_golden("incomplete.json"))
    assert result.incomplete_ids
    assert result.verified is False
    assert_not_verified_if_incomplete(result)
    result.verified = True
    with pytest.raises(IncompleteRecordError):
        assert_not_verified_if_incomplete(result)


def test_mismatch_against_reference_is_not_verified() -> None:
    result = run_certificate(load_packaged_golden("mismatch.json"))
    assert result.mismatches
    assert result.verified is False
    assert any(item.field == "net_this_certificate" for item in result.mismatches)


def test_float_rate_rejected() -> None:
    with pytest.raises((MoneyError, ValueError)):
        FinanceLine(
            line_id="L-float",
            description="SYNTHETIC",
            pricing_mode=PricingMode.SUPPLY_ONLY,
            quantity="1",
            unit_rate=1.5,  # type: ignore[arg-type]
        )


def test_supply_install_lump_and_percent_modes() -> None:
    supply = compute_works_line(
        FinanceLine(
            line_id="s",
            description="SYNTHETIC supply",
            pricing_mode=PricingMode.SUPPLY_ONLY,
            quantity="3",
            supply_rate="10",
        ),
        quantity_scope="this_period",
    )
    install = compute_works_line(
        FinanceLine(
            line_id="i",
            description="SYNTHETIC install",
            pricing_mode=PricingMode.INSTALLATION_ONLY,
            quantity="3",
            install_rate="4",
        ),
        quantity_scope="this_period",
    )
    both = compute_works_line(
        FinanceLine(
            line_id="b",
            description="SYNTHETIC both",
            pricing_mode=PricingMode.SUPPLY_AND_INSTALL,
            quantity="2",
            supply_rate="5",
            install_rate="7",
        ),
        quantity_scope="this_period",
    )
    lump = compute_works_line(
        FinanceLine(
            line_id="l",
            description="SYNTHETIC lump",
            pricing_mode=PricingMode.LUMP_SUM,
            quantity="1",
            lump_amount="99.995",
        ),
        quantity_scope="this_period",
    )
    assert supply.amount == Decimal("30.00")
    assert supply.material_amount == Decimal("30.00")
    assert install.labor_amount == Decimal("12.00")
    assert both.amount == Decimal("24.00")
    assert lump.amount == Decimal("100.00")
    assert lump.trace.rounding == "ROUND_HALF_UP"


def test_cumulative_qty_without_previous_is_incomplete() -> None:
    row = compute_works_line(
        FinanceLine(
            line_id="c",
            description="SYNTHETIC cumulative",
            pricing_mode=PricingMode.SUPPLY_ONLY,
            quantity="10",
            unit_rate="2",
        ),
        quantity_scope="cumulative",
    )
    assert row.complete is False
    assert row.amount is None


def test_cumulative_qty_uses_delta() -> None:
    row = compute_works_line(
        FinanceLine(
            line_id="c",
            description="SYNTHETIC cumulative",
            pricing_mode=PricingMode.SUPPLY_ONLY,
            quantity="10",
            previous_quantity="4",
            unit_rate="2",
        ),
        quantity_scope="cumulative",
    )
    assert row.amount == Decimal("12.00")


def test_duplicate_supervision_is_double_count() -> None:
    cert = load_packaged_golden("complete.json")
    extra = cert.lines[0].model_copy(
        update={
            "line_id": "FEE1",
            "pricing_mode": PricingMode.PERCENTAGE_FEE,
            "percent": "5",
            "quantity": None,
            "supply_rate": None,
            "install_rate": None,
        }
    )
    with pytest.raises(DoubleCountError, match="supervision"):
        compute_certificate(cert.model_copy(update={"lines": [*cert.lines, extra]}))


def test_duplicate_line_ids_rejected() -> None:
    cert = load_packaged_golden("complete.json")
    clone = cert.lines[0].model_copy()
    with pytest.raises(DoubleCountError, match="duplicate line"):
        compute_certificate(cert.model_copy(update={"lines": [*cert.lines, clone]}))


def test_finance_modules_do_not_use_openpyxl() -> None:
    root = Path(__file__).resolve().parents[1] / "src" / "dyar_ai_engine" / "finance"
    for path in root.rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        assert "import openpyxl" not in text
        assert "from openpyxl" not in text
        assert "load_workbook" not in text
        assert "data_only=True" not in text


def test_packaged_goldens_run() -> None:
    runs = {item.name: item.result for item in run_synthetic_goldens()}
    assert runs["complete.json"].verified is True
    assert runs["accountant_reviewed.json"].verified is True
    assert runs["incomplete.json"].verified is False
    assert runs["mismatch.json"].verified is False
