from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from dyar_ai_engine.finance.engine import run_certificate
from dyar_ai_engine.finance.types import FinanceCertificate, FinanceLine, PricingMode
from dyar_ai_engine.pricing.engine import price_certificate, run_synthetic_pricing
from dyar_ai_engine.pricing.errors import HoldoutPriceError, UnapprovedPriceError
from dyar_ai_engine.pricing.extract import extract_historical_rate
from dyar_ai_engine.pricing.finance_bridge import apply_quotes_to_certificate
from dyar_ai_engine.pricing.lookup import quote
from dyar_ai_engine.pricing.overrides import apply_override
from dyar_ai_engine.pricing.synthetic import seed_synthetic_book
from dyar_ai_engine.pricing.types import PriceEntry, PriceQuote, QuoteRequest


def test_synthetic_fallback_chain(tmp_path: Path) -> None:
    run = run_synthetic_pricing(tmp_path)
    by_id = {item.request_id: item for item in run.quotes}
    assert by_id["Q-TILE"].match == "exact_approved"
    assert by_id["Q-TILE"].material_cost == Decimal("87.50")
    assert by_id["Q-TILE"].labor_cost == Decimal("22.50")
    assert by_id["Q-TILE"].selling_rate == Decimal("140.00")
    assert by_id["Q-TILE"].contractual_rate == Decimal("110.00")
    assert by_id["Q-TILE"].selling_rate != by_id["Q-TILE"].contractual_rate
    assert by_id["Q-PAINT-HIST"].match == "exact_approved"
    assert by_id["Q-PAINT-HIST"].material_cost == Decimal("45.00")
    assert by_id["Q-EQUIV"].match == "approved_equivalent"
    assert by_id["Q-WOOD"].match == "historical_comparable"
    assert "not a current market price" in by_id["Q-WOOD"].notes
    assert by_id["Q-MISS"].match == "unknown_manual"
    assert by_id["Q-MISS"].needs_manual is True
    assert by_id["Q-MISS"].material_cost is None
    assert by_id["Q-STALE"].stale is True
    assert run.unknown >= 1
    assert run.stale >= 1


def test_historical_cutoff_excludes_future_approved(tmp_path: Path) -> None:
    book = seed_synthetic_book(tmp_path / "book.sqlite")
    quoted = quote(
        book,
        QuoteRequest(
            request_id="paint",
            item_code="PAINT-INT",
            spec="interior paint 2 coats",
            unit="m2",
            as_of=date(2025, 12, 1),
            mode="historical_eval",
            prediction_cutoff=date(2024, 12, 1),
        ),
    )
    assert quoted.material_cost == Decimal("45.00")
    later = quote(
        book,
        QuoteRequest(
            request_id="paint-new",
            item_code="PAINT-INT",
            spec="interior paint 2 coats",
            unit="m2",
            as_of=date(2025, 12, 1),
            mode="new_project",
        ),
    )
    assert later.material_cost == Decimal("55.00")
    book.close()


def test_draft_and_holdout_are_rejected(tmp_path: Path) -> None:
    book = seed_synthetic_book(tmp_path / "book.sqlite")
    with pytest.raises(HoldoutPriceError):
        extract_historical_rate(
            book,
            PriceEntry(
                entry_id="HOLD-X",
                item_code="TILE-60",
                spec="porcelain 60x60",
                unit="m2",
                material_cost=Decimal("1.00"),
                labor_cost=Decimal("1.00"),
                selling_rate=Decimal("1.00"),
                contractual_rate=Decimal("1.00"),
                effective_date=date(2023, 1, 1),
                source="synthetic://holdout",
                approval_status="approved",
                project_anon_id="SYNTH-HOLD-001",
                split="holdout",
                marker="SYNTHETIC",
            ),
            actor="test",
            source_uri="synthetic://holdout",
        )
    quoted = quote(
        book,
        QuoteRequest(
            request_id="paint",
            item_code="PAINT-INT",
            spec="interior paint 2 coats",
            unit="m2",
            as_of=date(2025, 8, 1),
            mode="new_project",
        ),
    )
    assert quoted.material_cost != Decimal("99.00")
    book.close()


def test_override_writes_audit(tmp_path: Path) -> None:
    book = seed_synthetic_book(tmp_path / "book.sqlite")
    apply_override(
        book,
        PriceEntry(
            entry_id="CAT-TILE-60-NEW",
            item_code="TILE-60",
            spec="porcelain 60x60",
            unit="m2",
            material_cost=Decimal("90.00"),
            labor_cost=Decimal("23.00"),
            selling_rate=Decimal("145.00"),
            contractual_rate=Decimal("112.00"),
            equivalent_spec="porcelain-floor",
            effective_date=date(2024, 11, 1),
            source="synthetic://override",
            approval_status="approved",
            marker="SYNTHETIC",
        ),
        actor="engineer",
        source_uri="synthetic://signed-note",
    )
    quoted = quote(
        book,
        QuoteRequest(
            request_id="tile",
            item_code="TILE-60",
            spec="porcelain 60x60",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="new_project",
        ),
    )
    assert quoted.material_cost == Decimal("90.00")
    actions = [event.action for event in book.audit_log("CAT-TILE-60")]
    assert "supersede" in actions
    assert any(event.action == "override" for event in book.audit_log("CAT-TILE-60-NEW"))
    book.close()


def test_finance_uses_material_labor_not_selling(tmp_path: Path) -> None:
    book = seed_synthetic_book(tmp_path / "book.sqlite")
    cert = FinanceCertificate(
        marker="SYNTHETIC",
        certificate_id="SYN-PRICE-1",
        review_status="engine_synthetic",
        lines=[
            FinanceLine(
                line_id="L1",
                description="SYNTHETIC tile",
                category="finishes",
                pricing_mode=PricingMode.SUPPLY_AND_INSTALL,
                quantity=Decimal("20"),
                unit="m2",
            )
        ],
    )
    request = QuoteRequest(
        request_id="L1",
        item_code="TILE-60",
        spec="porcelain 60x60",
        unit="m2",
        as_of=date(2024, 12, 1),
        mode="new_project",
    )
    priced, result, quotes = price_certificate(cert, book, {"L1": request})
    assert priced.lines[0].supply_rate == Decimal("87.50")
    assert priced.lines[0].install_rate == Decimal("22.50")
    assert priced.lines[0].unit_rate is None
    assert quotes[0].selling_rate == Decimal("140.00")
    assert result.internally_consistent is True
    book.close()


def test_stale_quote_does_not_fill_finance(tmp_path: Path) -> None:
    quote_row = PriceQuote(
        request_id="L1",
        match="exact_approved",
        item_code="SKIRT-MDF",
        spec="mdf skirting",
        unit="m2",
        material_cost=Decimal("12.00"),
        labor_cost=Decimal("8.00"),
        stale=True,
        needs_manual=False,
    )
    cert = FinanceCertificate(
        marker="SYNTHETIC",
        certificate_id="SYN-PRICE-2",
        lines=[
            FinanceLine(
                line_id="L1",
                description="SYNTHETIC skirt",
                pricing_mode=PricingMode.SUPPLY_AND_INSTALL,
                quantity=Decimal("10"),
                unit="m2",
            )
        ],
    )
    filled = apply_quotes_to_certificate(cert, {"L1": quote_row})
    assert filled.lines[0].supply_rate is None
    result = run_certificate(filled)
    assert result.verified is False


def test_unapproved_extract_rejected(tmp_path: Path) -> None:
    book = seed_synthetic_book(tmp_path / "book.sqlite")
    with pytest.raises(UnapprovedPriceError):
        extract_historical_rate(
            book,
            PriceEntry(
                entry_id="HIST-DRAFT",
                item_code="WOOD-FLOOR",
                spec="oak herringbone",
                unit="m2",
                material_cost=Decimal("1.00"),
                labor_cost=Decimal("1.00"),
                selling_rate=Decimal("1.00"),
                contractual_rate=Decimal("1.00"),
                effective_date=date(2023, 1, 1),
                source="synthetic://draft",
                approval_status="draft",
                project_anon_id="SYNTH-DEV-001",
                split="development",
                marker="SYNTHETIC",
            ),
            actor="test",
            source_uri="synthetic://draft",
        )
    book.close()


def test_missing_cost_fields_need_manual(tmp_path: Path) -> None:
    book = seed_synthetic_book(tmp_path / "book.sqlite")
    book.insert(
        PriceEntry(
            entry_id="CAT-PARTIAL",
            item_code="PARTIAL-1",
            spec="partial item",
            unit="m2",
            material_cost=Decimal("10.00"),
            labor_cost=None,
            selling_rate=Decimal("20.00"),
            contractual_rate=None,
            effective_date=date(2024, 1, 1),
            source="synthetic://partial",
            approval_status="approved",
            marker="SYNTHETIC",
        ),
        actor="test",
        source_uri="synthetic://partial",
    )
    quoted = quote(
        book,
        QuoteRequest(
            request_id="partial",
            item_code="PARTIAL-1",
            spec="partial item",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="new_project",
        ),
    )
    assert quoted.match == "exact_approved"
    assert "labor_cost" in quoted.missing_fields
    assert "contractual_rate" in quoted.missing_fields
    assert quoted.needs_manual is True
    book.close()


def test_float_price_rejected() -> None:
    with pytest.raises(Exception, match="float"):
        PriceEntry(
            entry_id="x",
            item_code="x",
            spec="x",
            unit="m2",
            material_cost=1.5,  # type: ignore[arg-type]
            effective_date=date(2024, 1, 1),
            source="synthetic://",
            approval_status="approved",
        )
