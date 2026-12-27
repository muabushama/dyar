"""SYNTHETIC price-book seed. Not a DYAR commercial price list."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from pathlib import Path

from dyar_ai_engine.pricing.book import PriceBook
from dyar_ai_engine.pricing.extract import extract_historical_rate
from dyar_ai_engine.pricing.types import PriceEntry

MARKER = "SYNTHETIC"


def seed_synthetic_book(path: Path) -> PriceBook:
    book = PriceBook(path)
    book.permit_project("SYNTH-DEV-001", split="development", permitted=True)
    book.permit_project("SYNTH-HOLD-001", split="holdout", permitted=False)
    actor = "synthetic-seed"
    uri = "synthetic://price-book"
    book.insert(
        _entry(
            "CAT-TILE-60",
            item_code="TILE-60",
            spec="porcelain 60x60",
            equivalent_spec="porcelain-floor",
            material="87.50",
            labor="22.50",
            selling="140.00",
            contractual="110.00",
            effective=date(2024, 1, 1),
            stale_after_days=400,
        ),
        actor=actor,
        source_uri=uri,
    )
    book.insert(
        _entry(
            "CAT-TILE-30",
            item_code="TILE-30",
            spec="porcelain 30x30",
            equivalent_spec="porcelain-floor",
            material="70.00",
            labor="20.00",
            selling="115.00",
            contractual="95.00",
            effective=date(2024, 1, 1),
        ),
        actor=actor,
        source_uri=uri,
    )
    book.insert(
        _entry(
            "CAT-PAINT",
            item_code="PAINT-INT",
            spec="interior paint 2 coats",
            equivalent_spec="paint-interior",
            material="45.00",
            labor="15.00",
            selling="80.00",
            contractual="60.00",
            effective=date(2024, 6, 1),
        ),
        actor=actor,
        source_uri=uri,
    )
    book.insert(
        _entry(
            "CAT-PAINT-FUTURE",
            item_code="PAINT-INT",
            spec="interior paint 2 coats",
            equivalent_spec="paint-interior",
            material="55.00",
            labor="18.00",
            selling="95.00",
            contractual="72.00",
            effective=date(2025, 6, 1),
        ),
        actor=actor,
        source_uri=uri,
    )
    book.insert(
        _entry(
            "CAT-PAINT-DRAFT",
            item_code="PAINT-INT",
            spec="interior paint 2 coats",
            equivalent_spec="paint-interior",
            material="99.00",
            labor="30.00",
            selling="160.00",
            contractual="120.00",
            effective=date(2025, 7, 1),
            status="draft",
        ),
        actor=actor,
        source_uri=uri,
    )
    book.insert(
        _entry(
            "CAT-STALE",
            item_code="SKIRT-MDF",
            spec="mdf skirting",
            equivalent_spec="skirting",
            material="12.00",
            labor="8.00",
            selling="25.00",
            contractual="20.00",
            effective=date(2022, 1, 1),
            stale_after_days=180,
        ),
        actor=actor,
        source_uri=uri,
    )
    extract_historical_rate(
        book,
        _entry(
            "HIST-WOOD",
            item_code="WOOD-FLOOR",
            spec="oak herringbone",
            equivalent_spec="wood-floor",
            material="200.00",
            labor="80.00",
            selling="320.00",
            contractual="280.00",
            effective=date(2023, 3, 1),
            project_anon_id="SYNTH-DEV-001",
            split="development",
            stale_after_days=365,
        ),
        actor=actor,
        source_uri=uri,
    )
    return book


def _entry(
    entry_id: str,
    *,
    item_code: str,
    spec: str,
    equivalent_spec: str,
    material: str,
    labor: str,
    selling: str,
    contractual: str,
    effective: date,
    status: str = "approved",
    project_anon_id: str | None = None,
    split: str | None = None,
    stale_after_days: int | None = None,
) -> PriceEntry:
    return PriceEntry(
        entry_id=entry_id,
        item_code=item_code,
        spec=spec,
        brand="SYNTHETIC-BRAND",
        unit="m2",
        material_cost=Decimal(material),
        labor_cost=Decimal(labor),
        selling_rate=Decimal(selling),
        contractual_rate=Decimal(contractual),
        supplier="SYNTHETIC-SUPPLIER",
        effective_date=effective,
        currency="EGP",
        source="synthetic://fixture",
        approval_status=status,  # type: ignore[arg-type]
        project_anon_id=project_anon_id,
        split=split,
        equivalent_spec=equivalent_spec,
        stale_after_days=stale_after_days,
        marker=MARKER,
    )
