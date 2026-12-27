"""Pricing engine: quote, override, extract, finance attach."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from dyar_ai_engine.finance.engine import run_certificate
from dyar_ai_engine.finance.results import CertificateResult
from dyar_ai_engine.finance.types import FinanceCertificate
from dyar_ai_engine.pricing.book import PriceBook
from dyar_ai_engine.pricing.finance_bridge import apply_quotes_to_certificate
from dyar_ai_engine.pricing.lookup import quote
from dyar_ai_engine.pricing.synthetic import seed_synthetic_book
from dyar_ai_engine.pricing.types import PriceQuote, QuoteRequest


@dataclass
class PricingRun:
    quotes: list[PriceQuote]
    book_path: Path
    exact: int
    equivalent: int
    historical: int
    unknown: int
    stale: int


def run_synthetic_pricing(artifact_root: Path) -> PricingRun:
    book_path = artifact_root / "pricing" / "price_book.sqlite"
    book = seed_synthetic_book(book_path)
    requests = _synthetic_requests()
    quotes = [quote(book, request) for request in requests]
    book.close()
    return PricingRun(
        quotes=quotes,
        book_path=book_path,
        exact=sum(item.match == "exact_approved" for item in quotes),
        equivalent=sum(item.match == "approved_equivalent" for item in quotes),
        historical=sum(item.match == "historical_comparable" for item in quotes),
        unknown=sum(item.match == "unknown_manual" for item in quotes),
        stale=sum(item.stale for item in quotes),
    )


def price_certificate(
    cert: FinanceCertificate,
    book: PriceBook,
    requests: dict[str, QuoteRequest],
) -> tuple[FinanceCertificate, CertificateResult, list[PriceQuote]]:
    quotes = [
        quote(book, requests[line.line_id])
        for line in cert.lines
        if line.line_id in requests
    ]
    by_id = {item.request_id: item for item in quotes}
    priced = apply_quotes_to_certificate(cert, by_id)
    return priced, run_certificate(priced), quotes


def write_counts(run: PricingRun, artifact_root: Path) -> Path:
    """Counts-only summary. Never writes EGP amounts."""
    directory = artifact_root / "pricing" / "v1"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / "synthetic-counts.json"
    payload = {
        "exact": run.exact,
        "equivalent": run.equivalent,
        "historical": run.historical,
        "unknown": run.unknown,
        "stale": run.stale,
        "invented_market": False,
        "training": False,
        "holdout_prices_used": False,
        "synthetic": True,
    }
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def _synthetic_requests() -> list[QuoteRequest]:
    return [
        QuoteRequest(
            request_id="Q-TILE",
            item_code="TILE-60",
            spec="porcelain 60x60",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="new_project",
        ),
        QuoteRequest(
            request_id="Q-PAINT-HIST",
            item_code="PAINT-INT",
            spec="interior paint 2 coats",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="historical_eval",
            prediction_cutoff=date(2024, 12, 1),
        ),
        QuoteRequest(
            request_id="Q-EQUIV",
            item_code="TILE-UNKNOWN",
            spec="porcelain-floor",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="new_project",
            equivalent_spec="porcelain-floor",
        ),
        QuoteRequest(
            request_id="Q-WOOD",
            item_code="WOOD-FLOOR",
            spec="oak herringbone",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="new_project",
        ),
        QuoteRequest(
            request_id="Q-MISS",
            item_code="GLASS-NONE",
            spec="unknown glass",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="new_project",
        ),
        QuoteRequest(
            request_id="Q-STALE",
            item_code="SKIRT-MDF",
            spec="mdf skirting",
            unit="m2",
            as_of=date(2024, 12, 1),
            mode="new_project",
        ),
    ]
