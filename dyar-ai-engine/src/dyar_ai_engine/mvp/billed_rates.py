"""Training-eligible billed rates. Fold tables must already exclude the evaluated project."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from pathlib import Path
from statistics import median

import pandas as pd

from dyar_ai_engine.etl.taxonomy import normalize_description, normalize_unit
from dyar_ai_engine.mvp.retrieve import HistoricalIndex, HistoricalItem

RATES_FILE = Path("finance") / "billed_rates.parquet"


def load_billed_medians(artifact_root: Path, catalog: pd.DataFrame) -> dict[str, Decimal]:
    path = Path(artifact_root) / RATES_FILE
    if not path.is_file() or catalog.empty:
        return {}
    frame = pd.read_parquet(path)
    if frame.empty:
        return {}
    lookup: dict[tuple[str, str], str] = {}
    for row in catalog.to_dict("records"):
        key = (
            normalize_description(str(row.get("description_normalized") or "")),
            normalize_unit(str(row.get("unit") or "")),
        )
        lookup.setdefault(key, str(row["catalog_key"]))
    collected: dict[str, list[Decimal]] = {}
    for row in frame.to_dict("records"):
        if not bool(row.get("training_eligible")):
            continue
        mapped = lookup.get(
            (
                normalize_description(str(row.get("description_normalized") or "")),
                normalize_unit(str(row.get("unit") or "")),
            )
        )
        raw = row.get("unit_rate")
        if mapped is None or raw in (None, ""):
            continue
        try:
            rate = Decimal(str(raw))
        except (InvalidOperation, ValueError):
            continue
        if rate <= 0:
            continue
        collected.setdefault(mapped, []).append(rate)
    return {key: _median(values) for key, values in collected.items() if values}


def apply_billed_rates(index: HistoricalIndex, billed: dict[str, Decimal]) -> HistoricalIndex:
    """Fill a missing historical median from billed selling rates. Do not invent a rate."""
    if not billed:
        return index
    items: list[HistoricalItem] = []
    for item in index.items:
        if item.rate_median is None and item.catalog_key in billed:
            items.append(
                HistoricalItem(
                    catalog_key=item.catalog_key,
                    description=item.description,
                    family=item.family,
                    unit=item.unit,
                    project_count=item.project_count,
                    qty_median=item.qty_median,
                    rate_median=billed[item.catalog_key],
                    material_median=item.material_median,
                    labor_median=item.labor_median,
                    qty_by_project=item.qty_by_project,
                    rate_by_project=item.rate_by_project,
                )
            )
        else:
            items.append(item)
    return HistoricalIndex(
        items=items,
        project_families=index.project_families,
        project_keys=index.project_keys,
        n_projects=index.n_projects,
    )


def _median(values: list[Decimal]) -> Decimal:
    return Decimal(str(median(values))).quantize(Decimal("0.0001"))
