"""Extract verified historical rates from permitted development projects only."""

from __future__ import annotations

from dyar_ai_engine.pricing.book import PriceBook
from dyar_ai_engine.pricing.errors import HoldoutPriceError, UnapprovedPriceError
from dyar_ai_engine.pricing.types import PriceEntry


def extract_historical_rate(
    book: PriceBook,
    entry: PriceEntry,
    *,
    actor: str,
    source_uri: str,
) -> PriceEntry:
    if not entry.project_anon_id:
        raise HoldoutPriceError("historical extract requires project_anon_id")
    if entry.split == "holdout" or not book.is_permitted(entry.project_anon_id):
        raise HoldoutPriceError(
            f"holdout/non-permitted project {entry.project_anon_id} cannot seed the price book"
        )
    if entry.approval_status != "approved":
        raise UnapprovedPriceError("only approved historical rates may be extracted")
    book.insert(entry, actor=actor, source_uri=source_uri, action="extract")
    return entry
