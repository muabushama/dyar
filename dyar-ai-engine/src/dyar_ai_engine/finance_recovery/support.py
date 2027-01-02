"""Decide what each certificate total rests on. The IS-1 definition is frozen.

IS-1: every billable line has an executed quantity and a unit rate that are both
numeric, read from stored numbers or evaluated from formulas on the same sheet, and
the total is the sum of quantity times rate. An explicit zero in either operand makes
the line zero. Any other blank operand fails the whole certificate. A cached formula
result is never an operand and never counts as support.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

from dyar_ai_engine.etl.textnorm import normalize_visible
from dyar_ai_engine.finance_recovery.sheet import Line, SheetMoney

IS1_DEFINITION = "IS-1"
Support = Literal["is1", "weaker_quantified_lines_only", "contract_only", "unsupported"]
LabelStatus = Literal["actual", "derived", "provisional", "unresolved"]
CENT = Decimal("0.01")
ZERO = Decimal("0")


@dataclass
class Assessment:
    support: Support
    label_status: LabelStatus
    is1_total: Decimal | None
    executed_gross: Decimal | None
    previous_gross: Decimal | None
    contract_value: Decimal | None
    contract_lines_blank: int
    footer_matches_lines: bool | None
    cached_matches: bool | None
    blank_lines: list[int] = field(default_factory=list)
    unvalued_lines: list[int] = field(default_factory=list)
    zeroed_lines: list[int] = field(default_factory=list)
    partly_earned_lines: list[int] = field(default_factory=list)
    unsummed_lines: list[int] = field(default_factory=list)
    undescribed_lines: list[int] = field(default_factory=list)
    value_conflict_lines: list[int] = field(default_factory=list)
    reasons: list[str] = field(default_factory=list)


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def line_earned(line: Line) -> Decimal | None:
    """Cumulative executed value from stored operands. None when an operand is blank."""
    quantity = line.cumulative_qty or line.current_qty
    if quantity is not None and quantity.complete and quantity.value == 0:
        return ZERO
    if quantity is None or not quantity.complete or line.rate is None or not line.rate.complete:
        return None
    result = quantity.value * line.rate.value  # type: ignore[operator]
    if line.completion is not None and line.completion.complete:
        return result * line.completion.value  # type: ignore[operator]
    # A completion column that is blank for a line with work done is a missing operand.
    return None if line.completion_expected and result != 0 else result


def is1_line(line: Line) -> Decimal | None:
    """Same rule as the original certificate extractor. See `etl.extract`."""
    operands = [item.value if item else None for item in (line.current_qty, line.rate)]
    if any(value is not None and value == 0 for value in operands):
        return ZERO
    if operands[0] is None or operands[1] is None:
        return None
    return operands[0] * operands[1]


def _product(quantity: Any, rate: Any) -> Decimal | None:
    if any(item is not None and item.complete and item.value == 0 for item in (quantity, rate)):
        return ZERO
    if quantity is None or rate is None or not quantity.complete or not rate.complete:
        return None
    return quantity.value * rate.value


def assess(sheet: SheetMoney, cached_sheet: Any | None = None) -> Assessment:
    gross = sheet.one("gross")
    gross_value = gross.amount.value if gross else None
    contract_parts = [_product(line.contract_qty, line.rate) for line in sheet.lines]
    contract_known = [part for part in contract_parts if part is not None]
    contract_blank = len(contract_parts) - len(contract_known)
    result = Assessment(
        support="unsupported",
        label_status="unresolved",
        is1_total=None,
        executed_gross=None,
        previous_gross=None,
        contract_value=sum(contract_known, ZERO) if contract_known and not contract_blank else None,
        contract_lines_blank=contract_blank,
        footer_matches_lines=None,
        cached_matches=_cached_matches(cached_sheet, gross),
        undescribed_lines=[line.row for line in sheet.lines if not line.description],
    )
    if sheet.kind == "contract_boq":
        result.support = "contract_only"
        result.reasons.append("contract_boq_has_no_executed_quantity")
        if contract_known and gross_value is not None:
            result.footer_matches_lines = _matches(sheet, contract_parts, gross_value)
        result.value_conflict_lines = _value_conflicts(sheet, contract_parts)
        complete = result.contract_value is not None and result.footer_matches_lines is True
        result.label_status = "derived" if complete else "provisional"
        if contract_blank:
            result.reasons.append("blank_contract_quantity")
        if result.value_conflict_lines:
            result.reasons.append("line_value_differs_from_quantity_times_rate")
        return result

    period = [(line, is1_line(line)) for line in sheet.lines]
    result.blank_lines = [line.row for line, value in period if value is None]
    result.zeroed_lines = [line.row for line in sheet.lines if line.zeroed_by_hand]
    result.partly_earned_lines = [
        line.row
        for line in sheet.lines
        if line.completion is not None
        and line.completion.value not in (None, Decimal("1"))
        and (line.cumulative_qty or line.current_qty) is not None
        and (line.cumulative_qty or line.current_qty).value not in (None, 0)  # type: ignore[union-attr]
    ]
    result.unsummed_lines = [
        line.row
        for line in sheet.lines
        if line.row not in sheet.summed_rows and line.value is not None and line.value.value
    ]
    if period and not result.blank_lines:
        result.is1_total = sum((value for _, value in period if value is not None), ZERO)
        result.support = "is1"
    earned = [line_earned(line) for line in sheet.lines]
    result.unvalued_lines = [
        line.row for line, value in zip(sheet.lines, earned, strict=True) if value is None
    ]
    result.value_conflict_lines = _value_conflicts(sheet, earned)
    if gross_value is not None:
        result.footer_matches_lines = _matches(sheet, earned, gross_value)
        result.executed_gross = gross_value
        if result.support == "unsupported":
            result.support = "weaker_quantified_lines_only"
    previous = [_product(line.previous_qty, line.rate) for line in sheet.lines]
    if previous and all(value is not None for value in previous):
        result.previous_gross = sum((value for value in previous if value is not None), ZERO)
    result.label_status = _label_status(sheet, result)
    result.reasons.extend(_reasons(sheet, result))
    return result


def _matches(sheet: SheetMoney, parts: list[Decimal | None], gross: Decimal) -> bool:
    """Line arithmetic against the footer. Blank lines keep the workbook's own value here.

    They are reported in `unvalued_lines`, so a match never hides a blank operand.
    """
    total = ZERO
    for line, part in zip(sheet.lines, parts, strict=True):
        shown = line.value.value if line.value else None
        total += part if part is not None else (shown or ZERO)
    return money(total) == money(gross)


def _value_conflicts(sheet: SheetMoney, parts: list[Decimal | None]) -> list[int]:
    return [
        line.row
        for line, part in zip(sheet.lines, parts, strict=True)
        if part is not None
        and line.value is not None
        and line.value.value is not None
        and money(part) != money(line.value.value)
    ]


def _label_status(sheet: SheetMoney, result: Assessment) -> LabelStatus:
    if result.executed_gross is None:
        return "unresolved"
    clean = result.support == "is1" and result.footer_matches_lines and not result.unvalued_lines
    return "derived" if clean and sheet.kind == "certificate" else "provisional"


def _reasons(sheet: SheetMoney, result: Assessment) -> list[str]:
    checks = (
        (bool(result.blank_lines), "blank_executed_quantity"),
        (bool(set(result.unvalued_lines) - set(result.blank_lines)), "blank_cumulative_operand"),
        (bool(result.zeroed_lines), "value_zeroed_by_hand"),
        (
            bool(set(result.value_conflict_lines) - set(result.zeroed_lines)),
            "line_value_differs_from_quantity_times_rate",
        ),
        (bool(result.partly_earned_lines), "completion_percent_changes_value"),
        (bool(result.unsummed_lines), "priced_line_outside_footer_sum"),
        (result.footer_matches_lines is False, "lines_do_not_match_footer"),
        (sheet.kind == "expected_certificate", "expected_not_issued"),
        (sheet.kind == "payment_request", "request_not_certificate"),
        (sheet.scope == "partial", "partial_scope"),
        (sheet.total_row is None, "no_footer_total"),
    )
    return [code for failed, code in checks if failed]


def _cached_matches(cached_sheet: Any | None, gross: Any) -> bool | None:
    """A consistency check only. It never raises the support level."""
    if cached_sheet is None or gross is None or gross.amount.value is None:
        return None
    raw = cached_sheet[gross.amount.cell].value
    if not isinstance(raw, (int, float)) or isinstance(raw, bool):
        return None
    return abs(Decimal(str(raw)) - gross.amount.value) <= CENT


@dataclass
class Settlement:
    gross: Decimal | None
    discount: Decimal | None
    deductions: Decimal | None
    supervision: Decimal | None
    net: Decimal | None
    payments: Decimal | None
    payment_count: int
    balance: Decimal | None
    checks: dict[str, bool]


def settle(sheet: SheetMoney) -> Settlement:
    """Recompute gross to balance from the footer. An absent component stays None."""
    gross_row = sheet.one("gross")
    gross = gross_row.amount.value if gross_row else None
    discount_row, net_row = sheet.one("discount"), sheet.one("net")
    supervision_row = sheet.one("supervision")
    deductions = [row.amount.value for row in sheet.rows("deduction")]
    payments = [row.amount.value for row in sheet.rows("payment")]
    deduction = sum(deductions, ZERO) if deductions else None  # type: ignore[arg-type]
    supervision = supervision_row.amount.value if supervision_row else None
    discount = discount_row.amount.value if discount_row else None
    net = net_row.amount.value if net_row else None
    if discount is None and gross is not None and net is not None and supervision is None:
        discount = gross - net + (deduction and -deduction or ZERO)
        discount = None if discount == 0 else discount
    if net is None:
        net = gross
    paid = sum(payments, ZERO) if payments else None  # type: ignore[arg-type]
    balance_row, paid_row = sheet.one("balance"), sheet.one("payments_total")
    balance = balance_row.amount.value if balance_row else None
    checks: dict[str, bool] = {}
    if gross is not None and net_row is not None:
        expected = gross - (discount or ZERO) - (deduction or ZERO) + (supervision or ZERO)
        checks["net"] = money(expected) == money(net)  # type: ignore[arg-type]
    if paid is not None and paid_row is not None:
        checks["payments_total"] = money(paid) == money(paid_row.amount.value)  # type: ignore[arg-type]
    if balance is not None and net is not None:
        checks["balance"] = money(net - (paid or ZERO)) == money(balance)
    return Settlement(
        gross=gross,
        discount=discount,
        deductions=deduction,
        supervision=supervision,
        net=net,
        payments=paid,
        payment_count=len(payments),
        balance=balance,
        checks=checks,
    )


def line_keys(sheet: SheetMoney) -> dict[tuple[str, int], Line]:
    """Match lines across sheets by text and occurrence, not by row number."""
    seen: Counter[str] = Counter()
    keyed: dict[tuple[str, int], Line] = {}
    for line in sheet.lines:
        text = normalize_visible(line.description)
        if text:
            keyed[(text, seen[text])] = line
            seen[text] += 1
    return keyed


def roll_forward(earlier: SheetMoney, later: SheetMoney) -> dict[str, int]:
    """Compare the later sheet's `previous` with the earlier sheet's cumulative quantity."""
    left, right = line_keys(earlier), line_keys(later)
    counts: Counter[str] = Counter()
    for key, line in right.items():
        before = left.get(key)
        if before is None:
            counts["new_lines"] += 1
            continue
        old, new = before.cumulative_qty or before.current_qty, line.previous_qty
        if old is None or new is None or old.value is None or new.value is None:
            counts["not_comparable"] += 1
        else:
            counts["previous_agrees" if old.value == new.value else "previous_differs"] += 1
        if before.rate and line.rate and before.rate.value != line.rate.value:
            counts["rate_changed"] += 1
    counts["dropped_lines"] = len(left.keys() - right.keys())
    return dict(counts)


def contained_share(part: SheetMoney, whole: SheetMoney) -> Decimal | None:
    """Share of valued lines in `part` that appear in `whole` with the same rate."""
    other = line_keys(whole)
    valued = {key: line for key, line in line_keys(part).items() if line_earned(line)}
    if not valued:
        return None
    hits = sum(
        1
        for key, line in valued.items()
        if key in other and other[key].rate and other[key].rate.value == line.rate.value  # type: ignore[union-attr]
    )
    return (Decimal(hits) / Decimal(len(valued))).quantize(Decimal("0.0001"))
