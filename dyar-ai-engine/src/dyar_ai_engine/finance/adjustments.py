"""Certificate-level adjustments. Unapproved extras do not enter net."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.finance.errors import DoubleCountError
from dyar_ai_engine.finance.rounding import quantize_money
from dyar_ai_engine.finance.traces import CalculationTrace, TraceBuilder
from dyar_ai_engine.finance.types import AdjustmentKind, FinanceAdjustment
from dyar_ai_engine.money import money_mul

ADDITIVE = {AdjustmentKind.APPROVED_VARIATION, AdjustmentKind.ADDITIONAL_WORK}
DEDUCTIVE = {
    AdjustmentKind.NEGATIVE_ADJUSTMENT,
    AdjustmentKind.RETURN,
    AdjustmentKind.DISCOUNT,
}


def compute_adjustment(
    item: FinanceAdjustment,
    *,
    bases: dict[str, Decimal | None],
) -> tuple[Decimal | None, CalculationTrace, bool]:
    builder = TraceBuilder(
        f"adj:{item.adjustment_id}",
        _expression(item),
    )
    builder.operand("amount", item.amount)
    builder.operand("percent", item.percent)
    if item.kind in ADDITIVE and not item.approved:
        return (
            None,
            builder.incomplete("R-VAR-1: unapproved variation/additional work excluded"),
            False,
        )
    if item.kind is AdjustmentKind.SUPERVISION_FEE or (
        item.kind is AdjustmentKind.DISCOUNT and item.discount_kind == "percent"
    ):
        return _percent_or_amount(item, bases, builder)
    if item.amount is None:
        return None, builder.incomplete("adjustment amount missing"), False
    amount = quantize_money(item.amount)
    builder.step("quantize", amount, amount=item.amount)
    if item.kind in DEDUCTIVE and amount < 0:
        amount = -amount
        builder.step("abs", amount)
        builder.note("deductions stored as positive reductions")
    return amount, builder.complete(amount), True


def assert_no_duplicate_supervision(
    adjustments: list[FinanceAdjustment],
    fee_lines: list[str],
) -> None:
    fee_adjs = [
        item.adjustment_id
        for item in adjustments
        if item.kind is AdjustmentKind.SUPERVISION_FEE
    ]
    if fee_adjs and fee_lines:
        raise DoubleCountError(
            "supervision fee present as both a line and a certificate adjustment: "
            f"lines={fee_lines} adjustments={fee_adjs}"
        )
    if len(fee_adjs) > 1:
        raise DoubleCountError(f"multiple supervision fee adjustments: {fee_adjs}")


def _percent_or_amount(
    item: FinanceAdjustment,
    bases: dict[str, Decimal | None],
    builder: TraceBuilder,
) -> tuple[Decimal | None, CalculationTrace, bool]:
    if item.percent is not None:
        base_name = item.fee_base or "executed_this_period"
        base = bases.get(base_name)
        builder.operand("base", base)
        builder.note(f"fee_base={base_name} (R-FEE-1 pending)")
        if base is None:
            return None, builder.incomplete("fee base missing"), False
        raw = money_mul(base, item.percent) / Decimal("100")
        builder.step("mul_div_100", raw, base=base, percent=item.percent)
        if item.amount is not None:
            quantized_amount = quantize_money(item.amount)
            quantized_raw = quantize_money(raw)
            if quantized_amount != quantized_raw:
                builder.note("provided amount disagrees with percent×base")
                return (
                    None,
                    builder.blocked("percent and amount disagree"),
                    False,
                )
        amount = quantize_money(raw)
        builder.step("quantize", amount, value=raw)
        return amount, builder.complete(amount), True
    if item.amount is None:
        return None, builder.incomplete("fee amount and percent missing"), False
    amount = quantize_money(item.amount)
    builder.step("quantize", amount, amount=item.amount)
    return amount, builder.complete(amount), True


def _expression(item: FinanceAdjustment) -> str:
    if item.percent is not None:
        return "quantize(base * percent / 100, 0.01, ROUND_HALF_UP)"
    return "quantize(amount, 0.01, ROUND_HALF_UP)"
