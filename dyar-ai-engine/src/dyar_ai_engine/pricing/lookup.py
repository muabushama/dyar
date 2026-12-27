"""Date-aware price lookup. Never invents a current market rate."""

from __future__ import annotations

from datetime import date, timedelta

from dyar_ai_engine.pricing.book import PriceBook
from dyar_ai_engine.pricing.types import MatchKind, PriceEntry, PriceQuote, QuoteRequest

_COST_FIELDS = ("material_cost", "labor_cost", "selling_rate", "contractual_rate")


def quote(book: PriceBook, request: QuoteRequest) -> PriceQuote:
    as_of = _as_of(request)
    exact = book.fetch_approved(
        item_code=request.item_code,
        spec=None,
        equivalent_spec=None,
        unit=request.unit,
        as_of=as_of,
        require_catalog=True,
    )
    if exact:
        return _from_entry(request, exact[0], "exact_approved", as_of)
    equivalent_key = request.equivalent_spec or request.spec
    equivalent = book.fetch_approved(
        item_code=None,
        spec=None,
        equivalent_spec=equivalent_key,
        unit=request.unit,
        as_of=as_of,
        require_catalog=True,
    )
    if equivalent:
        return _from_entry(request, equivalent[0], "approved_equivalent", as_of)
    historical = book.fetch_historical(
        item_code=request.item_code,
        spec=request.spec,
        unit=request.unit,
        as_of=as_of,
    )
    if historical:
        result = _from_entry(request, historical[0], "historical_comparable", as_of)
        extra = "historical comparable — not a current market price"
        result.notes = f"{result.notes}; {extra}".strip("; ")
        return result
    return PriceQuote(
        request_id=request.request_id,
        match="unknown_manual",
        item_code=request.item_code,
        spec=request.spec,
        unit=request.unit,
        currency=request.currency,
        needs_manual=True,
        missing_fields=list(_COST_FIELDS),
        notes="no approved or permitted historical rate at cutoff; not invented",
    )


def _as_of(request: QuoteRequest) -> date:
    if request.mode == "historical_eval":
        if request.prediction_cutoff is None:
            return request.as_of
        return min(request.as_of, request.prediction_cutoff)
    return request.as_of


def _from_entry(
    request: QuoteRequest, entry: PriceEntry, match: MatchKind, as_of: date
) -> PriceQuote:
    missing = [name for name in _COST_FIELDS if getattr(entry, name) is None]
    stale = False
    if entry.stale_after_days is not None:
        stale = entry.effective_date + timedelta(days=entry.stale_after_days) < as_of
    notes = []
    if stale:
        notes.append("stale relative to as_of")
    if missing:
        notes.append("missing " + ",".join(missing))
    return PriceQuote(
        request_id=request.request_id,
        match=match,
        entry_id=entry.entry_id,
        item_code=entry.item_code,
        spec=entry.spec,
        unit=entry.unit,
        material_cost=entry.material_cost,
        labor_cost=entry.labor_cost,
        selling_rate=entry.selling_rate,
        contractual_rate=entry.contractual_rate,
        currency=entry.currency,
        effective_date=entry.effective_date,
        source=entry.source,
        stale=stale,
        missing_fields=missing,
        needs_manual=match == "unknown_manual" or bool(missing),
        notes="; ".join(notes),
    )
