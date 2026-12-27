"""Approved price overrides with append-only audit history."""

from __future__ import annotations

from dyar_ai_engine.pricing.book import PriceBook
from dyar_ai_engine.pricing.types import PriceEntry


def apply_override(
    book: PriceBook,
    entry: PriceEntry,
    *,
    actor: str,
    source_uri: str,
) -> PriceEntry:
    if not source_uri.strip() or not actor.strip():
        raise ValueError("override requires actor and source_uri")
    if entry.approval_status != "approved":
        raise ValueError("override must be approved; drafts are not current prices")
    current = book.fetch_approved(
        item_code=entry.item_code,
        spec=None,
        equivalent_spec=None,
        unit=entry.unit,
        as_of=entry.effective_date,
        require_catalog=entry.project_anon_id is None,
    )
    for prior in current:
        if prior.entry_id == entry.entry_id:
            continue
        if prior.project_anon_id == entry.project_anon_id:
            book.supersede(prior.entry_id, actor=actor, source_uri=source_uri)
    book.insert(entry, actor=actor, source_uri=source_uri, action="override")
    return entry
