"""Whether a listed BOQ line was contracted, billed, or neither.

The private evidence file names each occurrence that has no contracted quantity.
A line absent from that file is treated as contracted. The file is never committed.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from decimal import Decimal, InvalidOperation
from pathlib import Path

import pandas as pd

CONTRACTED = "contracted"
BILLED = "billed_without_contracted_quantity"
NEVER_BILLED = "never_billed"
UNRESOLVED = "unresolved"
STATUSES = (CONTRACTED, BILLED, NEVER_BILLED, UNRESOLVED)
REAL = frozenset({CONTRACTED, BILLED})
EVIDENCE_NAME = "items-without-contracted-quantity.csv"
_BILLING = {
    "billed": BILLED,
    "not billed": NEVER_BILLED,
    "no billing columns in this project": UNRESOLVED,
}


def project_prefix(anon_id: str) -> str:
    """The four characters the evidence file uses for a development project."""
    if not anon_id.startswith("anon-") or len(anon_id) < 9:
        raise ValueError("anonymous id is not a development project id")
    return anon_id[5:9]


def load_evidence(path: Path, ids: Sequence[str]) -> dict[tuple[str, str], dict[str, str]]:
    """Map (anon_id, catalog_key) to status and the billed quantity, when one was recorded."""
    by_prefix = {project_prefix(anon): anon for anon in ids}
    if len(by_prefix) != len(ids):
        raise ValueError("development ids do not have distinct project prefixes")
    frame = pd.read_csv(path, dtype=str)
    needed = {"project", "catalog_key", "billing_evidence", "largest_billed_quantity"}
    missing = needed - set(frame.columns)
    if missing:
        raise ValueError(f"billing evidence is missing columns: {sorted(missing)}")
    found: dict[tuple[str, str], dict[str, str]] = {}
    for row in frame.to_dict("records"):
        prefix = str(row["project"])
        if prefix not in by_prefix:
            raise ValueError("billing evidence names a project outside the development list")
        status = _BILLING.get(str(row["billing_evidence"]))
        if status is None:
            raise ValueError("billing evidence has an unknown billing value")
        key = (by_prefix[prefix], str(row["catalog_key"]))
        if key in found:
            raise ValueError("billing evidence repeats a project item")
        quantity = str(row["largest_billed_quantity"] or "").strip()
        found[key] = {"status": status, "billed_quantity": quantity}
    return found


def occurrence_status(
    contracted: pd.DataFrame, evidence: Mapping[tuple[str, str], Mapping[str, str]]
) -> dict[tuple[str, str], str]:
    """One status per listed occurrence. Evidence that matches no occurrence is an error."""
    pairs = {
        (str(row["anon_id"]), str(row["catalog_key"]))
        for row in contracted.drop_duplicates(["anon_id", "catalog_key"]).to_dict("records")
    }
    unknown = set(evidence) - pairs
    if unknown:
        raise ValueError("billing evidence names an item that is not a listed occurrence")
    return {pair: evidence[pair]["status"] if pair in evidence else CONTRACTED for pair in pairs}


def status_counts(status: Mapping[tuple[str, str], str]) -> dict[str, int]:
    counts = Counter(status.values())
    return {name: int(counts.get(name, 0)) for name in STATUSES}


def unmatched_by_status(
    contracted: pd.DataFrame, status: Mapping[tuple[str, str], str]
) -> dict[str, int]:
    """Unmatched occurrences, split by billing status."""
    occ = contracted.drop_duplicates(["anon_id", "catalog_key"])
    spread = occ.groupby("catalog_key")["anon_id"].nunique()
    counts: Counter[str] = Counter()
    for row in occ.to_dict("records"):
        key = str(row["catalog_key"])
        if int(spread[key]) == 1:
            counts[status[(str(row["anon_id"]), key)]] += 1
    return {name: int(counts.get(name, 0)) for name in STATUSES}


def kept_occurrences(
    status: Mapping[tuple[str, str], str], *, contracted_or_billed: bool
) -> set[tuple[str, str]]:
    if not contracted_or_billed:
        return set(status)
    return {pair for pair, name in status.items() if name in REAL}


def real_amount_keys(
    contracted: pd.DataFrame,
    status: Mapping[tuple[str, str], str],
    evidence: Mapping[tuple[str, str], Mapping[str, str]],
) -> set[str]:
    """Identities with a present contracted quantity or a recorded billed quantity."""
    present = {
        (str(row["anon_id"]), str(row["catalog_key"]))
        for row in contracted.to_dict("records")
        if str(row.get("quantity.presence")) == "present"
    }
    keys: set[str] = set()
    for pair, name in status.items():
        billed = evidence.get(pair, {}).get("billed_quantity", "")
        contracted_amount = name == CONTRACTED and pair in present
        billed_amount = name == BILLED and _positive(billed)
        if contracted_amount or billed_amount:
            keys.add(pair[1])
    return keys


def _positive(value: str) -> bool:
    if not value:
        return False
    try:
        return Decimal(value) > 0
    except InvalidOperation:
        return False


def canonical_status(
    status: Mapping[tuple[str, str], str], canonical: Mapping[str, str]
) -> dict[tuple[str, str], str]:
    """After a merge, the strongest status of the joined lines wins."""
    rank = {CONTRACTED: 0, BILLED: 1, UNRESOLVED: 2, NEVER_BILLED: 3}
    best: dict[tuple[str, str], str] = {}
    for (anon, key), name in status.items():
        pair = (anon, canonical.get(key, key))
        current = best.get(pair)
        if current is None or rank[name] < rank[current]:
            best[pair] = name
    return best
