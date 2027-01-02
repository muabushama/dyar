"""Evaluation targets, and the fingerprint that ties every result to them.

Workbooks repeat one BOQ as successive versions: a client BOQ, a revision, then certificates.
Summing those sheets would count an item several times, so the latest sheet with a stated quantity
wins. Two rows for one item inside one sheet are separate lines and are added.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Literal

import pandas as pd

from dyar_ai_engine.etl.taxonomy import normalize_unit
from dyar_ai_engine.etl.versions import etl_root, resolve_etl_version

Status = Literal["required", "zero", "unknown"]
# latest_sheet: latest sheet with a stated quantity wins; same-sheet rows are added.
# legacy_listed: every catalog key is a target; quantity is the last present row.
Rule = Literal["latest_sheet", "legacy_listed"]
PRIMARY_RULE: Rule = "latest_sheet"
LEGACY_RULE: Rule = "legacy_listed"

# Units that measure the same thing. Every other unit forms a group of its own.
UNIT_GROUPS = {"مط": "lm", "مقط": "lump_sum", "ls": "lump_sum", "lump": "lump_sum"}
UNKNOWN_UNIT = "unknown"


def unit_group(unit: str | None) -> str:
    name = normalize_unit(unit or "")
    return UNIT_GROUPS.get(name, name)


@dataclass(frozen=True)
class TargetItem:
    """`required` has a positive contracted quantity. `zero` is listed in the BOQ at quantity 0.

    `unknown` is listed without a readable quantity, so it is neither required nor ruled out.
    """

    key: str
    unit: str
    status: Status
    quantity: Decimal | None
    rate: Decimal | None
    versions_disagree: bool = False


@dataclass(frozen=True)
class ProjectTargets:
    project_id: str
    items: tuple[TargetItem, ...]


def build_targets(
    contracted: pd.DataFrame, prices: pd.DataFrame, *, rule: Rule = PRIMARY_RULE
) -> dict[str, ProjectTargets]:
    rates = _latest_rates(prices)
    grouped: dict[str, dict[str, list[dict[str, object]]]] = {}
    for row in contracted.to_dict("records"):
        project = grouped.setdefault(str(row["anon_id"]), {})
        project.setdefault(str(row["catalog_key"]), []).append(row)
    choose = _legacy_item if rule == LEGACY_RULE else _item
    return {
        project_id: ProjectTargets(
            project_id,
            tuple(
                choose(key, rows, rates.get((project_id, key)))
                for key, rows in sorted(items.items())
            ),
        )
        for project_id, items in sorted(grouped.items())
    }


def _item(key: str, rows: list[dict[str, object]], rate: Decimal | None) -> TargetItem:
    sheets: dict[tuple[str, str], list[Decimal]] = {}
    for row in rows:
        value = row.get("quantity.value")
        if str(row.get("quantity.presence")) not in {"present", "zero"} or _blank(value):
            continue
        sheet = (str(row.get("source.document_id")), str(row.get("source.worksheet")))
        sheets.setdefault(sheet, []).append(Decimal(str(value)))
    parts = key.split("|")
    unit = unit_group(parts[2] if len(parts) > 2 else None)
    if not sheets:
        return TargetItem(key, unit, "unknown", None, rate)
    totals = [sum(values, Decimal("0")) for values in sheets.values()]
    quantity = totals[-1]
    return TargetItem(
        key=key,
        unit=unit,
        status="required" if quantity > 0 else "zero",
        quantity=quantity,
        rate=rate,
        versions_disagree=len(set(totals)) > 1,
    )


def _legacy_item(key: str, rows: list[dict[str, object]], rate: Decimal | None) -> TargetItem:
    """Matches the published scorer: last present quantity, every listed key is a target."""
    parts = key.split("|")
    unit = unit_group(parts[2] if len(parts) > 2 else None)
    quantity = None
    seen: list[Decimal] = []
    for row in rows:
        value = row.get("quantity.value")
        if str(row.get("quantity.presence")) != "present" or _blank(value):
            continue
        quantity = Decimal(str(value))
        seen.append(quantity)
    if quantity is None:
        return TargetItem(key, unit, "unknown", None, rate)
    return TargetItem(
        key=key,
        unit=unit,
        status="required" if quantity > 0 else "zero",
        quantity=quantity,
        rate=rate,
        versions_disagree=len(set(seen)) > 1,
    )


def _latest_rates(prices: pd.DataFrame) -> dict[tuple[str, str], Decimal]:
    out: dict[tuple[str, str], Decimal] = {}
    for row in prices.to_dict("records"):
        value = row.get("amount.value")
        if str(row.get("amount.presence")) == "present" and not _blank(value):
            out[(str(row["anon_id"]), str(row["catalog_key"]))] = Decimal(str(value))
    return out


def _blank(value: object) -> bool:
    return value is None or value == "" or (isinstance(value, float) and value != value)


def load_targets(
    artifact_root: Path, *, etl_version: str | None = None, rule: Rule = PRIMARY_RULE
) -> dict[str, ProjectTargets]:
    root = etl_root(artifact_root, etl_version)
    return build_targets(
        pd.read_parquet(root / "contracted_quantities.parquet"),
        pd.read_parquet(root / "price_history.parquet"),
        rule=rule,
    )


def fingerprint(
    targets: Mapping[str, ProjectTargets],
    *,
    etl_version: str,
    rule: Rule = PRIMARY_RULE,
) -> dict[str, str]:
    """Separate digests, so a mismatch says what changed: items, quantities or rates."""
    version = resolve_etl_version(etl_version)
    rows = [(pid, item) for pid, project in sorted(targets.items()) for item in project.items]
    parts = {
        "items": [[pid, item.key, item.status] for pid, item in rows],
        "quantities": [[pid, item.key, _text(item.quantity)] for pid, item in rows],
        "rates": [[pid, item.key, _text(item.rate)] for pid, item in rows],
    }
    digests = {
        name: hashlib.sha256(json.dumps(value, ensure_ascii=False).encode("utf-8")).hexdigest()
        for name, value in parts.items()
    }
    header = json.dumps({"etl_version": version, "rule": rule}, sort_keys=True)
    digests["all"] = hashlib.sha256(
        (header + "".join(digests.values())).encode("utf-8")
    ).hexdigest()
    digests["etl_version"] = version
    digests["rule"] = rule
    return digests


def _text(value: Decimal | None) -> str | None:
    # 5, 5.0 and 5E+0 are one value and must give one fingerprint.
    return None if value is None else format(value.normalize(), "f")
