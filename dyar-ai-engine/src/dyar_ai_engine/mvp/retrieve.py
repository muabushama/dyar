"""Historical item retrieval. Never uses the evaluation project's targets."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from statistics import median

import pandas as pd

from dyar_ai_engine.etl.taxonomy import classify_family, normalize_description, normalize_unit
from dyar_ai_engine.schema.values import Presence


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


def load_historical_index(
    artifact_root: Path,
    *,
    exclude_anon_id: str | None,
    holdout_anon_id: str | None,
) -> list[HistoricalItem]:
    root = artifact_root / "etl" / "v2"
    parquet = root / "contracted_quantities.parquet"
    if not parquet.is_file():
        raise FileNotFoundError(f"historical index missing: {parquet}")
    contracted = pd.read_parquet(parquet)
    prices = pd.read_parquet(root / "price_history.parquet")
    catalog = pd.read_parquet(root / "boq_catalog.parquet")
    blocked = {item for item in (exclude_anon_id, holdout_anon_id) if item}
    if "anon_id" in contracted.columns and blocked:
        contracted = contracted[~contracted["anon_id"].isin(blocked)]
        prices = prices[~prices["anon_id"].isin(blocked)]
    def _bucket() -> dict[str, list]:
        return {
            "qty": [],
            "rate": [],
            "mat": [],
            "lab": [],
            "projects": set(),
            "desc": "",
            "unit": "",
            "family": "",
        }

    by_key: dict[str, dict[str, list]] = defaultdict(_bucket)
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
    for row in contracted.to_dict("records"):
        key = str(row["catalog_key"])
        presence = str(row.get("quantity.presence") or Presence.MISSING)
        value = row.get("quantity.value")
        desc, family, unit = desc_map.get(key, (key, classify_family(key), "unknown"))
        bucket = by_key[key]
        bucket["desc"] = desc
        bucket["family"] = family
        bucket["unit"] = unit
        bucket["projects"].add(row["anon_id"])
        if presence == str(Presence.PRESENT) and value not in (None, ""):
            bucket["qty"].append(Decimal(str(value)))
    for row in prices.to_dict("records"):
        key = str(row["catalog_key"])
        presence = str(row.get("amount.presence") or Presence.MISSING)
        value = row.get("amount.value")
        if presence != str(Presence.PRESENT) or value in (None, ""):
            continue
        amount = Decimal(str(value))
        if key.endswith("|material"):
            by_key[key[: -len("|material")]]["mat"].append(amount)
        elif key.endswith("|labor"):
            by_key[key[: -len("|labor")]]["lab"].append(amount)
        else:
            by_key[key]["rate"].append(amount)
    items: list[HistoricalItem] = []
    for key, bucket in by_key.items():
        items.append(
            HistoricalItem(
                catalog_key=key,
                description=str(bucket["desc"] or key),
                family=str(bucket["family"] or "other"),
                unit=normalize_unit(str(bucket["unit"] or "")),
                project_count=len(bucket["projects"]),
                qty_median=_median(bucket["qty"]),
                rate_median=_median(bucket["rate"]),
                material_median=_median(bucket["mat"]),
                labor_median=_median(bucket["lab"]),
            )
        )
    return sorted(items, key=lambda item: (-item.project_count, item.catalog_key))


def select_items(items: list[HistoricalItem], *, min_projects: int = 2) -> list[HistoricalItem]:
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
