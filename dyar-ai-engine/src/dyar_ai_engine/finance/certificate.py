"""Certificate rollup: works, fees, adjustments, previous, payments, remaining."""

from __future__ import annotations

from collections import Counter
from decimal import Decimal

from dyar_ai_engine.finance.adjustments import (
    ADDITIVE,
    assert_no_duplicate_supervision,
    compute_adjustment,
)
from dyar_ai_engine.finance.errors import DoubleCountError
from dyar_ai_engine.finance.lines import compute_percentage_line, compute_works_line
from dyar_ai_engine.finance.policy import pending_approval_titles
from dyar_ai_engine.finance.reconcile import reconcile
from dyar_ai_engine.finance.results import CertificateResult
from dyar_ai_engine.finance.rounding import quantize_money
from dyar_ai_engine.finance.traces import CalculationTrace, TraceBuilder
from dyar_ai_engine.finance.types import AdjustmentKind, FinanceCertificate, PricingMode
from dyar_ai_engine.money import money_add, money_sub


def compute_certificate(cert: FinanceCertificate) -> CertificateResult:
    _assert_unique_ids(cert)
    fee_line_ids = [
        line.line_id for line in cert.lines if line.pricing_mode is PricingMode.PERCENTAGE_FEE
    ]
    assert_no_duplicate_supervision(cert.adjustments, fee_line_ids)

    contracted = _sum_contracted(cert)
    works = [
        compute_works_line(line, quantity_scope=cert.quantity_scope)
        for line in cert.lines
        if line.pricing_mode is not PricingMode.PERCENTAGE_FEE
    ]
    executed = _sum_complete([row.amount for row in works])
    material = _sum_complete([row.material_amount for row in works])
    labor = _sum_complete([row.labor_amount for row in works])
    categories = _category_totals(works)

    bases = {
        "executed_this_period": executed,
        "executed_after_discount": executed,
        "contracted_total": contracted,
    }
    fee_lines = [
        compute_percentage_line(line, bases=bases)
        for line in cert.lines
        if line.pricing_mode is PricingMode.PERCENTAGE_FEE
    ]
    fees_from_lines = _sum_complete([row.amount for row in fee_lines])

    adj_amounts: dict[str, Decimal | None] = {}
    adj_traces = []
    adj_complete = True
    for item in cert.adjustments:
        amount, trace, ok = compute_adjustment(item, bases=bases)
        adj_traces.append(trace)
        adj_amounts[item.adjustment_id] = amount
        adj_complete = adj_complete and ok

    grouped = _group_adjustments(cert, adj_amounts)
    if grouped["supervision"] is not None and fees_from_lines is not None:
        fees_total = money_add(grouped["supervision"], fees_from_lines)
    else:
        if grouped["supervision"] is not None:
            fees_total = grouped["supervision"]
        else:
            fees_total = fees_from_lines

    discount_exec = grouped["discount"]
    if discount_exec is not None and executed is not None:
        bases["executed_after_discount"] = money_sub(executed, discount_exec)

    deductions = _add_optional(grouped["returns"], grouped["negative"], grouped["discount"])
    gross = _gross(
        executed,
        grouped["variation"],
        grouped["additional"],
        fees_total,
        deductions,
    )
    previous, previous_ok = _previous_total(cert)
    paid, paid_ok = _payments_total(cert)

    net, net_trace = _net_this(cert, gross, previous)
    remaining, remaining_trace, overpayment = _remaining(net, paid)

    lines = works + fee_lines
    traces = [row.trace for row in lines] + adj_traces + [net_trace, remaining_trace]
    incomplete = [row.line_id for row in lines if not row.complete]
    incomplete.extend(
        item.adjustment_id
        for item in cert.adjustments
        if adj_amounts.get(item.adjustment_id) is None
    )
    if not previous_ok:
        incomplete.append("previous_certificates")
    if not paid_ok:
        incomplete.append("payments")
    if not adj_complete:
        incomplete.append("adjustments")

    internally = (
        not incomplete
        and gross is not None
        and net is not None
        and remaining is not None
        and executed is not None
    )
    mismatches = reconcile(
        cert,
        contracted=contracted,
        executed=executed,
        categories=categories,
        deductions=deductions,
        net=net,
        remaining=remaining,
        paid=paid,
    )
    verified = _verified(cert, internally, mismatches, incomplete)

    return CertificateResult(
        certificate_id=cert.certificate_id,
        currency=cert.currency,
        review_status=cert.review_status,
        lines=lines,
        contracted_total=contracted,
        executed_this_period=executed,
        material_total=material,
        labor_total=labor,
        fees_total=fees_total,
        variations_total=grouped["variation"],
        additional_works_total=grouped["additional"],
        returns_total=grouped["returns"],
        negative_adjustments_total=grouped["negative"],
        discounts_total=grouped["discount"],
        deductions_total=deductions,
        previous_certificates_total=previous,
        gross=gross,
        net_this_certificate=net,
        paid=paid,
        remaining_balance=remaining,
        category_totals=categories,
        traces=traces,
        mismatches=mismatches,
        incomplete_ids=sorted(set(incomplete)),
        pending_approvals=pending_approval_titles(),
        verified=verified,
        internally_consistent=internally and not mismatches,
        overpayment=overpayment,
        synthetic=cert.marker == "SYNTHETIC",
        notes=cert.notes,
    )


def _verified(
    cert: FinanceCertificate,
    internally: bool,
    mismatches: list,
    incomplete: list,
) -> bool:
    if incomplete or mismatches or not internally:
        return False
    if cert.review_status == "accountant_reviewed":
        return cert.marker == "SYNTHETIC" or bool(cert.reviewer)
    if cert.review_status == "engine_synthetic":
        return cert.marker == "SYNTHETIC"
    return False


def _assert_unique_ids(cert: FinanceCertificate) -> None:
    line_ids = [line.line_id for line in cert.lines]
    dup_lines = [key for key, count in Counter(line_ids).items() if count > 1]
    if dup_lines:
        raise DoubleCountError(f"duplicate line ids: {dup_lines}")
    adj_ids = [item.adjustment_id for item in cert.adjustments]
    dup_adj = [key for key, count in Counter(adj_ids).items() if count > 1]
    if dup_adj:
        raise DoubleCountError(f"duplicate adjustment ids: {dup_adj}")
    prev_ids = [item.certificate_id for item in cert.previous_certificates]
    dup_prev = [key for key, count in Counter(prev_ids).items() if count > 1]
    if dup_prev:
        raise DoubleCountError(f"duplicate previous certificate ids: {dup_prev}")


def _sum_contracted(cert: FinanceCertificate) -> Decimal | None:
    if not cert.contracted_lines:
        return None
    rows = [
        compute_works_line(line, quantity_scope="this_period") for line in cert.contracted_lines
    ]
    if any(not row.complete for row in rows):
        return None
    return _sum_complete([row.amount for row in rows])


def _sum_complete(values: list[Decimal | None]) -> Decimal | None:
    if any(value is None for value in values):
        return None
    total = Decimal("0")
    for value in values:
        assert value is not None
        total = money_add(total, value)
    return quantize_money(total)


def _category_totals(works: list) -> dict[str, Decimal]:
    totals: dict[str, Decimal] = {}
    for row in works:
        if not row.complete or row.amount is None:
            continue
        current = totals.get(row.category, Decimal("0"))
        totals[row.category] = quantize_money(money_add(current, row.amount))
    return totals


def _group_adjustments(
    cert: FinanceCertificate,
    amounts: dict[str, Decimal | None],
) -> dict[str, Decimal | None]:
    buckets = {
        "variation": AdjustmentKind.APPROVED_VARIATION,
        "additional": AdjustmentKind.ADDITIONAL_WORK,
        "returns": AdjustmentKind.RETURN,
        "negative": AdjustmentKind.NEGATIVE_ADJUSTMENT,
        "discount": AdjustmentKind.DISCOUNT,
        "supervision": AdjustmentKind.SUPERVISION_FEE,
    }
    grouped: dict[str, Decimal | None] = {}
    for name, kind in buckets.items():
        values = [
            amounts[item.adjustment_id]
            for item in cert.adjustments
            if item.kind is kind and (item.approved or kind not in ADDITIVE)
        ]
        if not values:
            grouped[name] = Decimal("0")
            continue
        grouped[name] = _sum_complete(values)
    return grouped


def _add_optional(*values: Decimal | None) -> Decimal | None:
    if any(value is None for value in values):
        return None
    total = Decimal("0")
    for value in values:
        assert value is not None
        total = money_add(total, value)
    return quantize_money(total)


def _gross(
    executed: Decimal | None,
    variation: Decimal | None,
    additional: Decimal | None,
    fees: Decimal | None,
    deductions: Decimal | None,
) -> Decimal | None:
    if None in {executed, variation, additional, fees, deductions}:
        return None
    assert executed is not None and variation is not None
    assert additional is not None and fees is not None and deductions is not None
    subtotal = money_add(money_add(executed, variation), additional)
    with_fees = money_add(subtotal, fees)
    return quantize_money(money_sub(with_fees, deductions))


def _previous_total(cert: FinanceCertificate) -> tuple[Decimal | None, bool]:
    if not cert.previous_certificates:
        return Decimal("0"), True
    values = [item.net for item in cert.previous_certificates]
    if any(value is None for value in values):
        return None, False
    return _sum_complete(values), True


def _payments_total(cert: FinanceCertificate) -> tuple[Decimal | None, bool]:
    if not cert.payments:
        return Decimal("0"), True
    values = [item.amount for item in cert.payments]
    if any(value is None for value in values):
        return None, False
    return _sum_complete(values), True


def _net_this(
    cert: FinanceCertificate,
    gross: Decimal | None,
    previous: Decimal | None,
) -> tuple[Decimal | None, CalculationTrace]:
    builder = TraceBuilder(
        f"cert:{cert.certificate_id}:net",
        "gross" if cert.quantity_scope == "this_period" else "gross − previous_certificates",
    )
    builder.operand("gross", gross)
    builder.operand("previous", previous)
    builder.note("R-SCOPE-1 pending")
    if gross is None:
        return None, builder.incomplete("gross incomplete")
    if cert.quantity_scope == "cumulative":
        if previous is None:
            return None, builder.incomplete("previous certificates required for cumulative scope")
        net = quantize_money(money_sub(gross, previous))
        builder.step("sub", net, gross=gross, previous=previous)
        return net, builder.complete(net)
    builder.step("identity", gross, gross=gross)
    return gross, builder.complete(gross)


def _remaining(
    net: Decimal | None,
    paid: Decimal | None,
) -> tuple[Decimal | None, CalculationTrace, bool]:
    builder = TraceBuilder("remaining_balance", "net_this_certificate − paid")
    builder.operand("net", net)
    builder.operand("paid", paid)
    if net is None or paid is None:
        return None, builder.incomplete("net or paid missing"), False
    remaining = quantize_money(money_sub(net, paid))
    builder.step("sub", remaining, net=net, paid=paid)
    overpayment = remaining < 0
    if overpayment:
        builder.note("R-NEG-1: remaining negative (overpayment flagged, not clamped)")
    return remaining, builder.complete(remaining), overpayment
