"""Decimal recalculation of every dependent value. Totals use required, priced lines only."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from dyar_ai_engine.estimator.types import CategoryTotal, EstimateLine, HistoricalRange, Totals

QUANTITY_STEP = Decimal("0.001")
MONEY_STEP = Decimal("0.01")
WIDE_RANGE_RATIO = Decimal("3")
HISTORICAL_METHODS = {"historical_retrieval", "similar_project", "knn", "trained_model"}
UNCLEAR_UNITS = {"", "unknown"}
LUMP_SUM_UNITS = {"مقط", "مقطوعيه", "مقطوعية", "ls", "lump", "l.s"}


def round_quantity(value: Decimal | None) -> Decimal | None:
    return None if value is None else value.quantize(QUANTITY_STEP, rounding=ROUND_HALF_UP)


def round_money(value: Decimal | None) -> Decimal | None:
    """Half-up, like Excel's ROUND, so workbook formulas and the engine agree."""
    return None if value is None else value.quantize(MONEY_STEP, rounding=ROUND_HALF_UP)


def multiply(quantity: Decimal | None, rate: Decimal | None) -> Decimal | None:
    if quantity is None or rate is None:
        return None
    return round_money(quantity * rate)


def recalculate_line(line: EstimateLine) -> EstimateLine:
    value = multiply(line.quantity, line.unit_rate)
    unexplained = None
    if None not in (line.unit_rate, line.material_cost, line.labor_cost):
        unexplained = line.unit_rate - line.material_cost - line.labor_cost  # type: ignore[operator]
    updated = line.model_copy(
        update={
            "line_value": value,
            "material_value": multiply(line.quantity, line.material_cost),
            "labor_value": multiply(line.quantity, line.labor_cost),
            "unexplained_unit_cost": unexplained,
        }
    )
    flags = _flags(updated)
    status = "ok"
    if value is None:
        status = "unresolved"
    elif not line.reviewed and (flags or line.inclusion != "required"):
        status = "review"
    return updated.model_copy(update={"flags": flags, "review_status": status})


def _flags(line: EstimateLine) -> list[str]:
    flags: list[str] = []
    if line.quantity is None:
        flags.append("quantity_unknown")
    elif line.quantity_method in HISTORICAL_METHODS:
        flags.append("quantity_from_history")
    elif line.quantity_method in {"qty_per_area", "qty_per_room"}:
        flags.append("quantity_from_ratio")
    if line.unit_rate is None:
        flags.append("rate_unknown")
    elif line.rate_source == "historical_reference":
        flags.append("rate_undated")
    if line.material_cost is None or line.labor_cost is None:
        flags.append("cost_split_incomplete")
    elif line.unexplained_unit_cost is not None and line.unexplained_unit_cost < 0:
        flags.append("cost_exceeds_rate")
    if "quantity" not in line.corrected_fields and _wide(line.quantity_range):
        flags.append("quantity_varies_widely")
    if line.rate_source == "historical_reference" and _wide(line.rate_range):
        flags.append("rate_varies_widely")
    if line.unit in UNCLEAR_UNITS:
        flags.append("unit_unclear")
    if line.unit in LUMP_SUM_UNITS:
        flags.append("unit_lump_sum")
    return flags


def _wide(spread: HistoricalRange | None) -> bool:
    if spread is None or spread.projects < 2:
        return False
    return spread.low <= 0 or spread.high / spread.low > WIDE_RANGE_RATIO


def recalculate(lines: list[EstimateLine]) -> tuple[list[EstimateLine], Totals]:
    updated = [recalculate_line(line) for line in lines]
    required = [line for line in updated if line.inclusion == "required"]
    categories: list[CategoryTotal] = []
    for name in dict.fromkeys(line.category for line in required):
        members = [line for line in required if line.category == name]
        values = _known(members, "line_value")
        categories.append(
            CategoryTotal(
                category=name,
                priced_total=_sum(values),
                priced_items=len(values),
                unresolved_items=len(members) - len(values),
                incomplete_items=sum(1 for line in members if line.review_status != "ok"),
                split_missing_items=sum(
                    1
                    for line in members
                    if line.material_cost is None or line.labor_cost is None
                ),
            )
        )
    values = _known(required, "line_value")
    material = _known(required, "material_value")
    labor = _known(required, "labor_value")
    return updated, Totals(
        categories=categories,
        project_total=_sum(values),
        complete=bool(required) and len(values) == len(required),
        required_items=len(required),
        priced_items=len(values),
        unresolved_items=len(required) - len(values),
        material_total=_sum(material),
        material_items=len(material),
        labor_total=_sum(labor),
        labor_items=len(labor),
    )


def _known(lines: list[EstimateLine], name: str) -> list[Decimal]:
    return [value for line in lines if (value := getattr(line, name)) is not None]


def _sum(values: list[Decimal]) -> Decimal | None:
    return sum(values, Decimal("0")) if values else None
