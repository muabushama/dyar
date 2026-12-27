"""Line-level amounts. Missing inputs stay incomplete; nothing is fabricated."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict

from dyar_ai_engine.finance.rounding import quantize_money
from dyar_ai_engine.finance.traces import CalculationTrace, TraceBuilder
from dyar_ai_engine.finance.types import FeeBase, FinanceLine, PricingMode
from dyar_ai_engine.money import money_add, money_mul, money_sub

LineKind = Literal["works", "fee", "contracted"]


class LineComputation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_id: str
    kind: LineKind
    category: str
    amount: Decimal | None
    material_amount: Decimal | None
    labor_amount: Decimal | None
    trace: CalculationTrace
    complete: bool
    fee_base: FeeBase | None = None
    percent: Decimal | None = None


def _qty_for_scope(
    line: FinanceLine,
    *,
    quantity_scope: str,
    builder: TraceBuilder,
) -> Decimal | None:
    builder.operand("quantity", line.quantity)
    builder.operand("previous_quantity", line.previous_quantity)
    if quantity_scope == "cumulative":
        if line.quantity is None or line.previous_quantity is None:
            builder.note("R-CUM-1: cumulative qty requires previous_quantity")
            return None
        this_period = money_sub(line.quantity, line.previous_quantity)
        builder.step(
            "sub",
            this_period,
            cumulative=line.quantity,
            previous=line.previous_quantity,
        )
        return this_period
    return line.quantity


def compute_works_line(line: FinanceLine, *, quantity_scope: str) -> LineComputation:
    builder = TraceBuilder(
        f"line:{line.line_id}:amount",
        _expression(line),
    )
    if line.pricing_mode is PricingMode.PERCENTAGE_FEE:
        return LineComputation(
            line_id=line.line_id,
            kind="fee",
            category=line.category,
            amount=None,
            material_amount=None,
            labor_amount=None,
            trace=builder.incomplete("percentage fee is computed in the certificate pass"),
            complete=False,
            fee_base=line.fee_base or "executed_this_period",
            percent=line.percent,
        )
    if line.pricing_mode is PricingMode.LUMP_SUM:
        return _lump_sum(line, builder)

    qty = _qty_for_scope(line, quantity_scope=quantity_scope, builder=builder)
    if qty is None:
        return _incomplete(line, builder, "quantity missing")

    material: Decimal | None = None
    labor: Decimal | None = None
    if line.pricing_mode is PricingMode.SUPPLY_ONLY:
        rate = line.supply_rate if line.supply_rate is not None else line.unit_rate
        builder.operand("supply_rate", rate)
        if rate is None:
            return _incomplete(line, builder, "supply/unit rate missing")
        material = money_mul(qty, rate)
        builder.step("mul", material, qty=qty, rate=rate)
        total = material
    elif line.pricing_mode is PricingMode.INSTALLATION_ONLY:
        rate = line.install_rate if line.install_rate is not None else line.unit_rate
        builder.operand("install_rate", rate)
        if rate is None:
            return _incomplete(line, builder, "install/unit rate missing")
        labor = money_mul(qty, rate)
        builder.step("mul", labor, qty=qty, rate=rate)
        total = labor
    elif line.pricing_mode is PricingMode.SUPPLY_AND_INSTALL:
        total, material, labor = _supply_and_install(line, qty, builder)
        if total is None:
            return _incomplete(line, builder, "supply+install rates missing")
    else:
        return _incomplete(line, builder, f"unsupported pricing_mode {line.pricing_mode}")

    total, material, labor = _apply_line_discount(line, total, material, labor, builder)
    quantized = quantize_money(total)
    builder.step("quantize", quantized, value=total)
    if material is not None:
        material = quantize_money(material)
    if labor is not None:
        labor = quantize_money(labor)
    return LineComputation(
        line_id=line.line_id,
        kind="works",
        category=line.category,
        amount=quantized,
        material_amount=material,
        labor_amount=labor,
        trace=builder.complete(quantized),
        complete=True,
    )


def compute_percentage_line(
    line: FinanceLine,
    *,
    bases: dict[str, Decimal | None],
) -> LineComputation:
    builder = TraceBuilder(
        f"line:{line.line_id}:fee",
        "quantize(base * percent / 100, 0.01, ROUND_HALF_UP)",
    )
    base_name = line.fee_base or "executed_this_period"
    base = bases.get(base_name)
    builder.operand("percent", line.percent)
    builder.operand("base", base)
    builder.operand("fee_base", None)
    builder.note(f"fee_base={base_name} (R-FEE-1 pending)")
    if line.percent is None or base is None:
        return LineComputation(
            line_id=line.line_id,
            kind="fee",
            category=line.category,
            amount=None,
            material_amount=None,
            labor_amount=None,
            trace=builder.incomplete("percent or fee base missing"),
            complete=False,
            fee_base=base_name,
            percent=line.percent,
        )
    hundred = Decimal("100")
    raw = money_mul(base, line.percent) / hundred
    builder.step("mul_div_100", raw, base=base, percent=line.percent)
    amount = quantize_money(raw)
    builder.step("quantize", amount, value=raw)
    return LineComputation(
        line_id=line.line_id,
        kind="fee",
        category=line.category,
        amount=amount,
        material_amount=None,
        labor_amount=None,
        trace=builder.complete(amount),
        complete=True,
        fee_base=base_name,
        percent=line.percent,
    )


def _supply_and_install(
    line: FinanceLine,
    qty: Decimal,
    builder: TraceBuilder,
) -> tuple[Decimal | None, Decimal | None, Decimal | None]:
    builder.operand("supply_rate", line.supply_rate)
    builder.operand("install_rate", line.install_rate)
    builder.operand("unit_rate", line.unit_rate)
    if line.supply_rate is not None and line.install_rate is not None:
        material = money_mul(qty, line.supply_rate)
        labor = money_mul(qty, line.install_rate)
        builder.step("mul", material, qty=qty, supply_rate=line.supply_rate)
        builder.step("mul", labor, qty=qty, install_rate=line.install_rate)
        total = money_add(material, labor)
        builder.step("add", total, material=material, labor=labor)
        builder.note("R-SPLIT-1: split rates used; composite unit_rate ignored")
        return total, material, labor
    if line.unit_rate is not None:
        total = money_mul(qty, line.unit_rate)
        builder.step("mul", total, qty=qty, unit_rate=line.unit_rate)
        builder.note("composite unit_rate; material/labor split unknown")
        return total, None, None
    if line.material_amount is not None and line.labor_amount is not None:
        builder.operand("material_amount", line.material_amount)
        builder.operand("labor_amount", line.labor_amount)
        total = money_add(line.material_amount, line.labor_amount)
        builder.step(
            "add",
            total,
            material=line.material_amount,
            labor=line.labor_amount,
        )
        return total, line.material_amount, line.labor_amount
    return None, None, None


def _lump_sum(line: FinanceLine, builder: TraceBuilder) -> LineComputation:
    builder.operand("lump_amount", line.lump_amount)
    builder.operand("quantity", line.quantity)
    if line.lump_amount is None:
        return _incomplete(line, builder, "lump_amount missing")
    if line.quantity is not None and line.quantity != Decimal("1"):
        return LineComputation(
            line_id=line.line_id,
            kind="works",
            category=line.category,
            amount=None,
            material_amount=None,
            labor_amount=None,
            trace=builder.blocked("R-LUMP-1: lump-sum qty is not 1"),
            complete=False,
        )
    amount = quantize_money(line.lump_amount)
    builder.step("quantize", amount, lump_amount=line.lump_amount)
    return LineComputation(
        line_id=line.line_id,
        kind="works",
        category=line.category,
        amount=amount,
        material_amount=None,
        labor_amount=None,
        trace=builder.complete(amount),
        complete=True,
    )


def _apply_line_discount(
    line: FinanceLine,
    total: Decimal,
    material: Decimal | None,
    labor: Decimal | None,
    builder: TraceBuilder,
) -> tuple[Decimal, Decimal | None, Decimal | None]:
    if line.line_discount is None:
        return total, material, labor
    builder.operand("line_discount", line.line_discount)
    if line.line_discount_kind == "percent":
        hundred = Decimal("100")
        cut = money_mul(total, line.line_discount) / hundred
        builder.step("percent_discount", cut, total=total, percent=line.line_discount)
    else:
        cut = line.line_discount
        builder.step("amount_discount", cut, discount=cut)
    reduced = money_sub(total, cut)
    builder.step("sub", reduced, total=total, discount=cut)
    return reduced, material, labor


def _expression(line: FinanceLine) -> str:
    if line.pricing_mode is PricingMode.LUMP_SUM:
        return "quantize(lump_amount, 0.01, ROUND_HALF_UP)"
    if line.pricing_mode is PricingMode.SUPPLY_AND_INSTALL:
        return "quantize(qty * supply_rate + qty * install_rate − line_discount, 0.01)"
    if line.pricing_mode is PricingMode.INSTALLATION_ONLY:
        return "quantize(qty * install_rate − line_discount, 0.01, ROUND_HALF_UP)"
    if line.pricing_mode is PricingMode.PERCENTAGE_FEE:
        return "quantize(base * percent / 100, 0.01, ROUND_HALF_UP)"
    return "quantize(qty * supply_rate − line_discount, 0.01, ROUND_HALF_UP)"


def _incomplete(line: FinanceLine, builder: TraceBuilder, reason: str) -> LineComputation:
    return LineComputation(
        line_id=line.line_id,
        kind="fee" if line.pricing_mode is PricingMode.PERCENTAGE_FEE else "works",
        category=line.category,
        amount=None,
        material_amount=None,
        labor_amount=None,
        trace=builder.incomplete(reason),
        complete=False,
        fee_base=line.fee_base,
        percent=line.percent,
    )
