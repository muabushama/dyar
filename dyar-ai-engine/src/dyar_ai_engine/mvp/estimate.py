"""Quantity hierarchy and pricing. Never fills missing with zero."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.mvp.drawing_qty import quantity_from_drawing
from dyar_ai_engine.mvp.external_qty import quantity_from_external
from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.models import knn_quantity, ridge_quantity
from dyar_ai_engine.mvp.retrieve import HistoricalItem
from dyar_ai_engine.mvp.select import AREA_FAMILIES, COUNT_UNITS, nearest_projects
from dyar_ai_engine.mvp.types import InclusionStatus, PredictedLine, QtyMethod

PAINT_FAMILIES = {"paint", "paint_plastic", "paint_oil"}


def estimate_line(
    item: HistoricalItem,
    ctx: InferenceContext,
    *,
    neighbor_ids: list[str] | None = None,
    inclusion: InclusionStatus = "required",
    reason: str = "",
    qty_mode: str = "v2",
) -> PredictedLine:
    missing: list[str] = []
    evidence: list[str] = []
    if reason:
        evidence.append(reason)
    qty, qty_method = _quantity(item, ctx, evidence, missing, neighbor_ids or [], qty_mode=qty_mode)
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
    if inclusion in {"optional", "confirm"}:
        review = "review" if review == "ok" else review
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
        inclusion=inclusion,
    )


def _quantity(
    item: HistoricalItem,
    ctx: InferenceContext,
    evidence: list[str],
    missing: list[str],
    neighbor_ids: list[str],
    *,
    qty_mode: str = "v2",
) -> tuple[Decimal | None, QtyMethod]:
    unit = item.unit
    if qty_mode in {"eng", "ext"}:
        drawn = quantity_from_drawing(item, ctx.drawing)
        if drawn is not None:
            qty, basis = drawn
            evidence.append(basis)
            return qty, "engineering_calculation"
        if qty_mode == "ext":
            external = quantity_from_external(item, ctx.drawing, ctx.external_factors)
            if external is not None:
                qty, basis = external
                evidence.append(basis)
                return qty, "qty_per_area"
        qty_mode = "median"
    if qty_mode in {"v1", "median"}:
        if (
            qty_mode == "v1"
            and ctx.indoor_area_m2 is not None
            and unit == "m2"
            and item.family in AREA_FAMILIES
        ):
            factor = Decimal("2.4") if item.family in PAINT_FAMILIES else Decimal("1")
            qty = (ctx.indoor_area_m2 * factor).quantize(Decimal("0.01"))
            evidence.append("v1 qty_per_area indoor_area_m2")
            return qty, "qty_per_area"
        if item.qty_median is not None:
            label = "historical_median" if qty_mode == "median" else "v1_historical_median"
            evidence.append(f"{label} projects={item.project_count}")
            return item.qty_median, "historical_retrieval"
        missing.append("no_historical_qty")
        return None, "unknown"
    if unit in COUNT_UNITS and ctx.indoor_area_m2 is not None:
        evidence.append("skip_area_ratio_for_count_unit")
    if ctx.indoor_area_m2 is not None and unit == "m2" and item.family in AREA_FAMILIES:
        factor = Decimal("2.4") if item.family in PAINT_FAMILIES else Decimal("1")
        qty = (ctx.indoor_area_m2 * factor).quantize(Decimal("0.01"))
        evidence.append("engineering_or_qty_per_area indoor_area_m2")
        return qty, "qty_per_area"
    if (
        unit in COUNT_UNITS
        and ctx.room_count
        and item.family
        in {
            "door",
            "window",
            "lighting",
            "sanitary",
        }
    ):
        qty = Decimal(ctx.room_count)
        evidence.append(f"qty_per_room room_count={ctx.room_count}")
        return qty, "qty_per_room"
    knn = knn_quantity(item, neighbor_ids)
    if knn is not None:
        evidence.append(f"knn_similar_projects n={len(neighbor_ids)}")
        return knn, "knn"
    if neighbor_ids:
        for anon in neighbor_ids:
            if anon in item.qty_by_project:
                evidence.append(f"similar_project {anon[:8]}")
                return item.qty_by_project[anon], "similar_project"
    ridge, ridge_note = ridge_quantity(item)
    if ridge is not None:
        evidence.append(ridge_note)
        return ridge, "trained_model"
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


def neighbor_ids_for(ctx: InferenceContext, index) -> list[str]:
    from dyar_ai_engine.mvp.retrieve import HistoricalIndex

    if not isinstance(index, HistoricalIndex):
        return []
    return nearest_projects(index, ctx.family_set(), k=3)
