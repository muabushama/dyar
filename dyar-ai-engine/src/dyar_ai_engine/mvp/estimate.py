"""Quantity hierarchy and pricing. Never fills missing with zero."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.retrieve import HistoricalItem
from dyar_ai_engine.mvp.types import PredictedLine


def estimate_line(item: HistoricalItem, ctx: InferenceContext) -> PredictedLine:
    missing: list[str] = []
    evidence: list[str] = []
    qty, qty_method = _quantity(item, ctx, evidence, missing)
    rate, rate_source = _rate(item, evidence, missing)
    material = item.material_median
    labor = item.labor_median
    line_total = None
    complete = False
    if qty is not None and rate is not None:
        line_total = (qty * rate).quantize(Decimal("0.01"))
        complete = True
    elif qty is None:
        missing.append("quantity")
    if rate is None:
        missing.append("unit_rate")
    review = "ok" if complete and qty_method != "unknown" else "review"
    if qty is None or rate is None:
        review = "unresolved"
    return PredictedLine(
        item_code=item.catalog_key,
        description_ar=item.description,
        category=item.family,
        unit=item.unit,
        quantity=qty,
        quantity_method=qty_method,
        material_cost=material,
        labor_cost=labor,
        unit_rate=rate,
        unit_rate_source=rate_source,
        line_total=line_total,
        evidence=evidence,
        review_status=review,
        missing=missing,
        total_complete=complete,
    )


def _quantity(
    item: HistoricalItem,
    ctx: InferenceContext,
    evidence: list[str],
    missing: list[str],
) -> tuple[Decimal | None, str]:
    if ctx.indoor_area_m2 is not None and item.unit == "m2" and item.family in {
        "paint",
        "paint_plastic",
        "paint_oil",
        "ceramic_tile",
        "porcelain_tile",
        "gypsum_ceiling",
        "plaster",
    }:
        factor = Decimal("2.4") if item.family.startswith("paint") else Decimal("1")
        qty = (ctx.indoor_area_m2 * factor).quantize(Decimal("0.01"))
        evidence.append("qty_per_area indoor_area_m2")
        return qty, "qty_per_area"
    if item.qty_median is not None:
        evidence.append(f"historical_median projects={item.project_count}")
        return item.qty_median, "historical_retrieval"
    missing.append("no_historical_qty")
    return None, "unknown"


def _rate(
    item: HistoricalItem, evidence: list[str], missing: list[str]
) -> tuple[Decimal | None, str]:
    if item.rate_median is not None:
        evidence.append("historical_unit_rate undated")
        return item.rate_median, "historical_reference"
    missing.append("no_historical_rate")
    return None, "unknown"
