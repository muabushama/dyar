"""Historical item retrieval. Never uses the evaluation project's targets."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from statistics import median
from typing import TYPE_CHECKING

import pandas as pd

from dyar_ai_engine.etl.taxonomy import classify_family, normalize_description, normalize_unit
from dyar_ai_engine.etl.versions import etl_root
from dyar_ai_engine.schema.values import Presence

if TYPE_CHECKING:
    from dyar_ai_engine.canonical.mapping import IdentityMap


@dataclass
class HistoricalItem:
    catalog_key: str
    description: str
    family: str
    unit: str
    project_count: int
    qty_median: Decimal | None
    rate_median: Decimal | None
    material_median: Decimal | None
    labor_median: Decimal | None
    qty_by_project: dict[str, Decimal] = field(default_factory=dict)
    rate_by_project: dict[str, Decimal] = field(default_factory=dict)


@dataclass
class HistoricalIndex:
    items: list[HistoricalItem]
    project_families: dict[str, set[str]]
    project_keys: dict[str, set[str]]
    n_projects: int


def load_historical_index(
    artifact_root: Path,
    *,
    exclude_anon_id: str | None,
    holdout_anon_id: str | None,
) -> list[HistoricalItem]:
    return load_index(
        artifact_root,
        exclude_anon_id=exclude_anon_id,
        holdout_anon_id=holdout_anon_id,
    ).items


def load_index(
    artifact_root: Path,
    *,
    exclude_anon_id: str | None,
    holdout_anon_id: str | None,
    identity: IdentityMap | None = None,
    etl_version: str | None = None,
) -> HistoricalIndex:
    root = etl_root(artifact_root, etl_version)
    contracted = pd.read_parquet(root / "contracted_quantities.parquet")
    prices = pd.read_parquet(root / "price_history.parquet")
    catalog = pd.read_parquet(root / "boq_catalog.parquet")
    blocked = {item for item in (exclude_anon_id, holdout_anon_id) if item}
    if "anon_id" in contracted.columns and blocked:
        contracted = contracted[~contracted["anon_id"].isin(blocked)]
        prices = prices[~prices["anon_id"].isin(blocked)]
    if identity is not None:
        from dyar_ai_engine.canonical.apply import canonicalize_tables

        contracted, prices, catalog = canonicalize_tables(contracted, prices, catalog, identity)

    def _bucket() -> dict[str, object]:
        return {
            "qty": [],
            "rate": [],
            "mat": [],
            "lab": [],
            "projects": set(),
            "qty_by": {},
            "rate_by": {},
            "desc": "",
            "unit": "",
            "family": "",
        }

    by_key: dict[str, dict[str, object]] = defaultdict(_bucket)
    desc_map = {}
    if len(catalog):
        desc_map = {
            str(row["catalog_key"]): (
                str(row.get("description_normalized") or ""),
                str(row.get("family") or "other"),
                str(row.get("unit") or ""),
            )
            for row in catalog.to_dict("records")
        }
    project_families: dict[str, set[str]] = defaultdict(set)
    project_keys: dict[str, set[str]] = defaultdict(set)
    listed: dict[tuple[str, str], list[dict[str, object]]] = defaultdict(list)
    for row in contracted.to_dict("records"):
        key = str(row["catalog_key"])
        anon = str(row["anon_id"])
        desc, family, unit = desc_map.get(key, (key, classify_family(key), "unknown"))
        if family == "other":
            family = classify_family(desc or key)
        if family == "other":
            try:
                from dyar_ai_engine.external.learn import suggest_family

                guessed = suggest_family(desc or key, artifact_root)
                if guessed:
                    family = guessed
            except Exception:
                pass
        bucket = by_key[key]
        bucket["desc"] = desc
        bucket["family"] = family
        bucket["unit"] = unit
        listed[(anon, key)].append(row)
    # Blank or zero contracted lines are unused template rows, not project scope.
    # Latest sheet wins, matching the contracted item-target rule.
    for (anon, key), rows in listed.items():
        qty = _latest_positive_contracted(rows)
        if qty is None:
            continue
        bucket = by_key[key]
        family = str(bucket["family"] or "other")
        projects = bucket["projects"]
        assert isinstance(projects, set)
        projects.add(anon)
        project_keys[anon].add(key)
        project_families[anon].add(family)
        qty_list = bucket["qty"]
        assert isinstance(qty_list, list)
        qty_list.append(qty)
        qty_by = bucket["qty_by"]
        assert isinstance(qty_by, dict)
        qty_by[anon] = qty
    for row in prices.to_dict("records"):
        key = str(row["catalog_key"])
        anon = str(row.get("anon_id") or "")
        presence = str(row.get("amount.presence") or Presence.MISSING)
        value = row.get("amount.value")
        if presence != str(Presence.PRESENT) or value in (None, ""):
            continue
        amount = Decimal(str(value))
        if key.endswith("|material"):
            base = key[: -len("|material")]
            mat = by_key[base]["mat"]
            assert isinstance(mat, list)
            mat.append(amount)
        elif key.endswith("|labor"):
            base = key[: -len("|labor")]
            lab = by_key[base]["lab"]
            assert isinstance(lab, list)
            lab.append(amount)
        else:
            rate_list = by_key[key]["rate"]
            assert isinstance(rate_list, list)
            rate_list.append(amount)
            if anon:
                rate_by = by_key[key]["rate_by"]
                assert isinstance(rate_by, dict)
                rate_by[anon] = amount
    items: list[HistoricalItem] = []
    for key, bucket in by_key.items():
        projects = bucket["projects"]
        assert isinstance(projects, set)
        qty_by = bucket["qty_by"]
        rate_by = bucket["rate_by"]
        assert isinstance(qty_by, dict)
        assert isinstance(rate_by, dict)
        qty_list = bucket["qty"]
        rate_list = bucket["rate"]
        mat = bucket["mat"]
        lab = bucket["lab"]
        assert isinstance(qty_list, list)
        assert isinstance(rate_list, list)
        assert isinstance(mat, list)
        assert isinstance(lab, list)
        items.append(
            HistoricalItem(
                catalog_key=key,
                description=str(bucket["desc"] or key),
                family=str(bucket["family"] or "other"),
                unit=normalize_unit(str(bucket["unit"] or "")),
                project_count=len(projects),
                qty_median=_median(qty_list),
                rate_median=_median(rate_list),
                material_median=_median(mat),
                labor_median=_median(lab),
                qty_by_project={str(k): Decimal(str(v)) for k, v in qty_by.items()},
                rate_by_project={str(k): Decimal(str(v)) for k, v in rate_by.items()},
            )
        )
    items = sorted(items, key=lambda item: (-item.project_count, item.catalog_key))
    return HistoricalIndex(
        items=items,
        project_families={k: set(v) for k, v in project_families.items()},
        project_keys={k: set(v) for k, v in project_keys.items()},
        n_projects=len(project_families),
    )


def select_items(items: list[HistoricalItem], *, min_projects: int = 2) -> list[HistoricalItem]:
    """Baseline frequent-item retrieval (Phase 6.6)."""
    selected = [item for item in items if item.project_count >= min_projects]
    if selected:
        return selected
    return [item for item in items if item.project_count >= 1][:80]


def similar_items(
    items: list[HistoricalItem], description: str, unit: str
) -> list[HistoricalItem]:
    folded = normalize_description(description)
    unit_n = normalize_unit(unit)
    family = classify_family(description)
    hits = [
        item
        for item in items
        if item.unit == unit_n and (item.family == family or folded in item.description)
    ]
    return hits


def _median(values: list[Decimal]) -> Decimal | None:
    if not values:
        return None
    return Decimal(str(median(values)))


def _blank_quantity(value: object) -> bool:
    return value is None or value == "" or (isinstance(value, float) and value != value)


def _latest_positive_contracted(rows: list[dict[str, object]]) -> Decimal | None:
    """Positive contracted quantity on the latest sheet. Blank or zero is not work."""
    sheets: dict[tuple[str, str], list[Decimal]] = {}
    for row in rows:
        value = row.get("quantity.value")
        if str(row.get("quantity.presence")) not in {str(Presence.PRESENT), str(Presence.ZERO)}:
            continue
        if _blank_quantity(value):
            continue
        sheet = (str(row.get("source.document_id")), str(row.get("source.worksheet")))
        sheets.setdefault(sheet, []).append(Decimal(str(value)))
    if not sheets:
        return None
    quantity = sum(list(sheets.values())[-1], Decimal("0"))
    return quantity if quantity > 0 else None
