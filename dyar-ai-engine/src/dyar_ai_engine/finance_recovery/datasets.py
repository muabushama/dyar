"""Build the finance tables from recovered sheets. Money stays Decimal and is written as text."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from dyar_ai_engine.etl.taxonomy import normalize_unit
from dyar_ai_engine.etl.textnorm import normalize_visible
from dyar_ai_engine.finance_recovery.cost_list import CostSheet, build_cost_list
from dyar_ai_engine.finance_recovery.documents import payment_schedule, printed_in, printed_numbers
from dyar_ai_engine.finance_recovery.sheet import (
    FooterRow,
    Line,
    SheetMoney,
    decimal_text,
)
from dyar_ai_engine.finance_recovery.support import (
    IS1_DEFINITION,
    ZERO,
    Assessment,
    Settlement,
    contained_share,
    line_earned,
    line_keys,
    money,
    roll_forward,
)

Row = dict[str, Any]
RATIO = Decimal("0.000001")
CURRENCY = "EGP"


@dataclass
class SheetCase:
    anon_id: str
    sheet_ref: str
    source_sha256: str
    sheet: SheetMoney
    assessment: Assessment
    settlement: Settlement


@dataclass
class DocumentText:
    anon_id: str
    source_sha256: str
    text: str


@dataclass
class Tables:
    rows: dict[str, list[Row]] = field(default_factory=dict)
    unresolved_cost_sheets: dict[str, str] = field(default_factory=dict)


def build_tables(cases: list[SheetCase], documents: list[DocumentText]) -> Tables:
    by_project: dict[str, list[SheetCase]] = defaultdict(list)
    for case in cases:
        by_project[case.anon_id].append(case)
    names = (
        "certificates", "line_items", "billed_rates", "payments", "adjustments",
        "contract_values", "additional_work", "certificate_roll_forward",
        "cost_relationships", "project_rollup", "planned_payments", "document_corroboration",
    )  # fmt: skip
    tables = Tables(rows={name: [] for name in names})
    for anon_id in sorted(by_project):
        project = by_project[anon_id]
        latest = latest_certificate(project)
        duplicates = {case.sheet_ref: _contained(case, project) for case in project}
        for case in project:
            tables.rows["certificates"].append(_certificate(case, latest, duplicates))
            tables.rows["line_items"].extend(_line_items(case, latest, duplicates))
            tables.rows["adjustments"].extend(_adjustments(case, latest))
            if case.sheet.kind == "contract_boq":
                tables.rows["contract_values"].append(_contract_value(case))
        tables.rows["payments"].extend(_payments(project, latest))
        tables.rows["billed_rates"].extend(_billed_rates(project))
        tables.rows["additional_work"].extend(_additional_work(project, latest))
        tables.rows["certificate_roll_forward"].extend(_roll_forwards(project))
        tables.rows["cost_relationships"].extend(_relationships(project, latest))
        tables.rows["project_rollup"].append(_rollup(anon_id, project, latest, duplicates))
    for document in documents:
        planned, checks = _document_rows(document, by_project.get(document.anon_id, []))
        tables.rows["planned_payments"].extend(planned)
        tables.rows["document_corroboration"].extend(checks)
    cost_rows, tables.unresolved_cost_sheets = build_cost_list(
        [CostSheet(case.anon_id, case.sheet_ref, case.sheet) for case in cases]
    )
    tables.rows["company_cost_list"] = cost_rows
    return tables


def series(project: list[SheetCase]) -> list[SheetCase]:
    """Cumulative main certificates in number order. Partial sheets are never in the series."""
    main = [
        case
        for case in project
        if case.sheet.kind in {"certificate", "expected_certificate"}
        and case.sheet.scope == "main"
        and case.sheet.sequence is not None
    ]
    return sorted(main, key=lambda case: case.sheet.sequence or 0)


def latest_certificate(project: list[SheetCase]) -> SheetCase | None:
    ordered = series(project)
    return ordered[-1] if ordered else None


def _contained(case: SheetCase, project: list[SheetCase]) -> Decimal | None:
    """Highest share of this sheet's valued lines repeated in a main certificate."""
    main = series(project)
    if case.sheet.kind == "contract_boq" or case in main:
        return None
    shares = [contained_share(case.sheet, other.sheet) for other in main]
    return max((share for share in shares if share is not None), default=None)


def _source(case: SheetCase, cell: str | None) -> Row:
    return {"source_sha256": case.source_sha256, "sheet_ref": case.sheet_ref, "cell": cell}


def _cell(row: FooterRow | None) -> str | None:
    return row.amount.cell if row else None


def _dates(case: SheetCase) -> Row:
    sheet = case.sheet
    basis = "sheet_title" if sheet.title_date else "header_cell" if sheet.header_date else None
    conflict = bool(
        sheet.title_date
        and sheet.header_date
        and not sheet.header_date.startswith(sheet.title_date[:7])
    )
    return {
        "document_date": sheet.title_date or sheet.header_date,
        "document_date_basis": basis,
        "document_date_conflict": conflict,
        "document_date_status": "provisional" if basis else "unresolved",
    }


def _reconciled(case: SheetCase) -> bool:
    result, checks = case.assessment, case.settlement.checks
    return (
        case.sheet.kind == "certificate"
        and result.support == "is1"
        and result.label_status == "derived"
        and bool(checks)
        and all(checks.values())
    )


def _certificate(
    case: SheetCase, latest: SheetCase | None, duplicates: dict[str, Decimal | None]
) -> Row:
    sheet, result, settled = case.sheet, case.assessment, case.settlement
    contained = duplicates[case.sheet_ref]
    return {
        "anon_id": case.anon_id,
        "kind": sheet.kind,
        "scope": sheet.scope,
        "sequence": sheet.sequence,
        "is_latest_in_series": case is latest,
        "cumulative": sheet.scope == "main" and sheet.columns.get("cumulative_qty") is not None,
        "share_of_lines_in_main_certificate": decimal_text(contained),
        "currency": CURRENCY,
        "definition": IS1_DEFINITION,
        "support": result.support,
        "label_status": result.label_status,
        "period_gross": decimal_text(result.is1_total),
        "cumulative_gross": decimal_text(result.executed_gross),
        "contract_value": decimal_text(result.contract_value),
        "discount": decimal_text(settled.discount),
        "deductions": decimal_text(settled.deductions),
        "supervision": decimal_text(settled.supervision),
        "net": decimal_text(settled.net),
        "payments": decimal_text(settled.payments),
        "payment_count": settled.payment_count,
        "balance": decimal_text(settled.balance),
        "checks": settled.checks,
        "footer_matches_lines": result.footer_matches_lines,
        "cached_gross_matches": result.cached_matches,
        "line_count": len(sheet.lines),
        "blank_quantity_rows": result.blank_lines,
        "unvalued_rows": result.unvalued_lines,
        "zeroed_by_hand_rows": result.zeroed_lines,
        "value_conflict_rows": result.value_conflict_lines,
        "contract_rows_blank": result.contract_lines_blank,
        "reasons": result.reasons,
        "cells": {
            kind: _cell(sheet.one(kind))  # type: ignore[arg-type]
            for kind in (
                "gross", "discount", "deduction", "supervision", "net", "payments_total", "balance",
            )
        },
        "training_eligible": _reconciled(case),
        "use_once": case is latest or sheet.scope == "partial" and not contained,
        **_dates(case),
        **_source(case, _cell(sheet.one("gross"))),
    }  # fmt: skip


def _line_status(case: SheetCase, line: Line) -> str:
    sheet, result = case.sheet, case.assessment
    if sheet.kind == "contract_boq":
        blank = line.contract_qty is None or line.rate is None
        complete = not blank and line.contract_qty.complete and line.rate.complete  # type: ignore[union-attr]
        if not complete:
            return "unresolved"
        return "provisional" if line.row in result.value_conflict_lines else "derived"
    if line.row in result.blank_lines or line.row in result.unvalued_lines:
        return "unresolved"
    if sheet.kind != "certificate" or line.row in result.value_conflict_lines:
        return "provisional"
    return "derived" if line.value is not None else "provisional"


def _line_items(
    case: SheetCase, latest: SheetCase | None, duplicates: dict[str, Decimal | None]
) -> list[Row]:
    rows: list[Row] = []
    once = case is latest or case.sheet.scope == "partial" and not duplicates[case.sheet_ref]
    for line in case.sheet.lines:
        status = _line_status(case, line)
        contract = case.sheet.kind == "contract_boq"
        earned = None if contract else line_earned(line)
        quantity = line.contract_qty if contract else (line.cumulative_qty or line.current_qty)
        rows.append(
            {
                "anon_id": case.anon_id,
                "kind": case.sheet.kind,
                "sequence": case.sheet.sequence,
                "row": line.row,
                "section": line.section,
                "description_original": line.description,
                "description_normalized": normalize_visible(line.description),
                "unit_original": line.unit,
                "unit": normalize_unit(line.unit),
                "currency": CURRENCY,
                **{
                    name: decimal_text(item.value) if item else None
                    for name, item in (
                        ("contract_quantity", line.contract_qty),
                        ("previous_quantity", line.previous_qty),
                        ("current_quantity", line.current_qty),
                        ("cumulative_quantity", line.cumulative_qty),
                        ("completion", line.completion),
                        ("unit_rate", line.rate),
                        ("material_rate", line.material_rate),
                        ("labour_rate", line.labour_rate),
                    )
                },
                "earned_value": decimal_text(earned),
                "blank_operands": sorted(
                    {cell for item in (quantity, line.rate) if item for cell in item.blank_operands}
                ),
                "label_status": status,
                "training_eligible": (
                    status == "derived" and once and not contract and bool(earned)
                ),
                **_source(case, line.value.cell if line.value else None),
            }
        )
    return rows


def _payments(project: list[SheetCase], latest: SheetCase | None) -> list[Row]:
    """One row per payment. A main certificate repeats the whole earlier list."""
    chosen = [latest] if latest else []
    known: Counter[Decimal] = Counter()
    for case in chosen:
        known.update(_amounts(case))
    for case in project:
        if case in series(project) or not case.sheet.rows("payment"):
            continue
        if _amounts(case) - known:
            chosen.append(case)
    rows: list[Row] = []
    for case in chosen:
        repeats = _amounts(case)
        for index, item in enumerate(case.sheet.rows("payment"), start=1):
            amount = item.amount.value
            undated_repeat = repeats[amount] > 1 and item.note_date is None  # type: ignore[index]
            issued = case.sheet.kind == "certificate"
            rows.append(
                {
                    "anon_id": case.anon_id,
                    "payment_index": index,
                    "amount": decimal_text(amount),
                    "currency": CURRENCY,
                    "payment_date": item.note_date,
                    "payment_date_basis": item.note_date_basis,
                    "channel": item.channel,
                    "label_status": "actual" if issued and not undated_repeat else "provisional",
                    "evidence": "amount_typed_in_certificate_no_receipt",
                    "undated_repeat_of_same_amount": undated_repeat,
                    "first_seen_in_certificate": _first_seen(project, amount),
                    "training_eligible": issued
                    and not undated_repeat
                    and item.note_date is not None
                    and item.channel != "materials_purchase",
                    **_source(case, item.amount.cell),
                }
            )
    return rows


def _amounts(case: SheetCase) -> Counter[Decimal]:
    return Counter(
        item.amount.value for item in case.sheet.rows("payment") if item.amount.value is not None
    )


def _first_seen(project: list[SheetCase], amount: Decimal | None) -> int | None:
    for case in series(project):
        if amount in _amounts(case):
            return case.sheet.sequence
    return None


def _adjustments(case: SheetCase, latest: SheetCase | None) -> list[Row]:
    settled, rows = case.settlement, []
    for kind, amount in (
        ("discount", settled.discount),
        ("deduction", settled.deductions),
        ("supervision", settled.supervision),
    ):
        if amount is None:
            continue
        row = case.sheet.one(kind)  # type: ignore[arg-type]
        share = (amount / settled.gross).quantize(RATIO) if settled.gross else None
        typed = row is not None and not row.amount.formula
        clean = case.assessment.label_status == "derived"
        rows.append(
            {
                "anon_id": case.anon_id,
                "kind": kind,
                "document_kind": case.sheet.kind,
                "sequence": case.sheet.sequence,
                "amount": decimal_text(amount),
                "share_of_gross": decimal_text(share),
                "currency": CURRENCY,
                "basis": "typed_amount" if typed else "footer_arithmetic",
                "is_latest_in_series": case is latest,
                "reason_stated": False,
                "label_status": "provisional" if not clean else "actual" if typed else "derived",
                "training_eligible": clean and case is latest,
                **_source(case, _cell(row) or _cell(case.sheet.one("net"))),
            }
        )
    return rows


def _contract_value(case: SheetCase) -> Row:
    settled, result = case.settlement, case.assessment
    return {
        "anon_id": case.anon_id,
        "stated_gross": decimal_text(settled.gross),
        "line_sum": decimal_text(result.contract_value),
        "supervision": decimal_text(settled.supervision),
        "stated_final": decimal_text(settled.net),
        "currency": CURRENCY,
        "rows_without_quantity": result.contract_lines_blank,
        "value_conflict_rows": result.value_conflict_lines,
        "label_status": result.label_status,
        "signed_copy_seen": False,
        "training_eligible": result.label_status == "derived",
        **_dates(case),
        **_source(case, _cell(case.sheet.one("gross"))),
    }


def _billed_rates(project: list[SheetCase]) -> list[Row]:
    """One row per item and rate. Repeated cumulative sheets are not new observations."""
    found: dict[tuple[str, str, Decimal, str], Row] = {}
    for case in project:
        kind = case.sheet.kind
        basis = {
            "contract_boq": "contract",
            "certificate": "billed",
            "expected_certificate": "expected",
            "payment_request": "requested",
        }[kind]
        for line in case.sheet.lines:
            rate = line.rate
            if rate is None or not rate.complete or not rate.value or not line.description:
                continue
            earned = None if kind == "contract_boq" else line_earned(line)
            text, unit = normalize_visible(line.description), normalize_unit(line.unit)
            status = "derived" if rate.formula else "actual"
            if basis in {"expected", "requested"}:
                status = "provisional"
            row = found.setdefault(
                (text, unit, rate.value, basis),
                {
                    "anon_id": case.anon_id,
                    "description_normalized": text,
                    "unit": unit,
                    "unit_rate": decimal_text(rate.value),
                    "currency": CURRENCY,
                    "rate_basis": basis,
                    "rate_scope": "all_in_as_billed",
                    "work_done_at_this_rate": False,
                    "formula_rate": rate.formula,
                    "sheets": [],
                    "document_dates": [],
                    "label_status": status,
                },
            )
            row["work_done_at_this_rate"] |= bool(earned)
            row["sheets"].append(f"{case.sheet_ref}!{rate.cell}")
            when = _dates(case)["document_date"]
            if when and when not in row["document_dates"]:
                row["document_dates"].append(when)
    for row in found.values():
        row["price_date_status"] = "provisional" if row["document_dates"] else "unresolved"
        row["training_eligible"] = bool(
            row["rate_basis"] == "billed" and row["work_done_at_this_rate"]
        )
    return list(found.values())


def _additional_work(project: list[SheetCase], latest: SheetCase | None) -> list[Row]:
    """Lines that may be extra work. No approval was found, so all stay provisional."""
    if latest is None:
        return []
    bases = [case for case in project if case.sheet.kind == "contract_boq"]
    earlier = series(project)[:1] if series(project)[0] is not latest else []
    reference = bases[-1:] or earlier
    known = {key[0] for case in reference for key in line_keys(case.sheet)}
    texts = [key[0] for key in line_keys(latest.sheet)]
    if sum(text in known for text in texts) * 2 < len(texts):
        reference = []  # The reference covers another scope, so absence means nothing.
    rows: list[Row] = []
    for line in latest.sheet.lines:
        text = normalize_visible(line.description)
        reasons = ["marked_new_by_company"] if line.new_item else []
        if reference and text and text not in known:
            reasons.append("absent_from_contract_boq" if bases else "absent_from_first_certificate")
        if not reasons:
            continue
        rows.append(
            {
                "anon_id": latest.anon_id,
                "description_normalized": text,
                "section": line.section,
                "unit": normalize_unit(line.unit),
                "earned_value": decimal_text(line_earned(line)),
                "currency": CURRENCY,
                "basis": reasons,
                "approval_seen": False,
                "label_status": "provisional",
                "training_eligible": False,
                **_source(latest, line.value.cell if line.value else None),
            }
        )
    return rows


def _roll_forwards(project: list[SheetCase]) -> list[Row]:
    rows: list[Row] = []
    ordered = series(project)
    for before, after in zip(ordered, ordered[1:], strict=False):
        left, right = line_keys(before.sheet), line_keys(after.sheet)
        decreased, repriced, effect = 0, 0, ZERO
        for key in left.keys() & right.keys():
            old, new = left[key], right[key]
            old_qty, new_qty = old.cumulative_qty, new.cumulative_qty
            if old_qty is None or not old_qty.value:
                continue
            if new_qty is not None and new_qty.value is not None and new_qty.value < old_qty.value:
                decreased += 1
            if old.rate and new.rate and old.rate.value is not None and new.rate.value is not None:
                change = (new.rate.value - old.rate.value) * old_qty.value
                repriced += change != 0
                effect += change
        gap = (after.sheet.sequence or 0) - (before.sheet.sequence or 0)
        rows.append(
            {
                "anon_id": before.anon_id,
                "from_sequence": before.sheet.sequence,
                "to_sequence": after.sheet.sequence,
                "missing_between": gap - 1,
                "from_sheet": before.sheet_ref,
                "to_sheet": after.sheet_ref,
                **roll_forward(before.sheet, after.sheet),
                "done_quantity_decreased": decreased,
                "done_lines_repriced": repriced,
                "repricing_effect": decimal_text(effect),
                "currency": CURRENCY,
                "earlier_payments_all_repeated": not _amounts(before) - _amounts(after),
                "label_status": "provisional",
            }
        )
    return rows


def _relationships(project: list[SheetCase], latest: SheetCase | None) -> list[Row]:
    rows: list[Row] = []

    def add(name: str, top: Decimal | None, base: Decimal | None, case: SheetCase, status: str):
        if top is None or not base:
            return
        rows.append(
            {
                "anon_id": case.anon_id,
                "relationship": name,
                "value": decimal_text((top / base).quantize(RATIO)),
                "label_status": status,
                "training_eligible": status == "derived",
                **_source(case, _cell(case.sheet.one("gross"))),
            }
        )

    contracts = [case for case in project if case.sheet.kind == "contract_boq"]
    if latest is not None:
        settled, status = latest.settlement, latest.assessment.label_status
        add("discount_to_gross", settled.discount, settled.gross, latest, status)
        add("payments_to_net", settled.payments, settled.net, latest, status)
        value = latest.assessment.contract_value
        add("executed_to_contracted_same_sheet", settled.gross, value, latest, status)
        if len(contracts) > 1 and contracts[-1].assessment.label_status == "derived":
            gross = contracts[-1].settlement.gross
            add("executed_to_revised_contract", settled.gross, gross, latest, status)
    for before, after in zip(contracts, contracts[1:], strict=False):
        if len(line_keys(before.sheet)) != len(line_keys(after.sheet)):
            continue
        both = {before.assessment.label_status, after.assessment.label_status}
        status = "derived" if both == {"derived"} else "provisional"
        add(
            "revised_contract_to_earlier_contract",
            after.settlement.gross, before.settlement.gross, after, status,
        )  # fmt: skip
    for case in contracts:
        supervision, gross = case.settlement.supervision, case.settlement.gross
        add("supervision_to_gross", supervision, gross, case, case.assessment.label_status)
    return rows


def _rollup(
    anon_id: str,
    project: list[SheetCase],
    latest: SheetCase | None,
    duplicates: dict[str, Decimal | None],
) -> Row:
    partial = [
        {
            "sheet_ref": case.sheet_ref,
            "gross": decimal_text(case.settlement.gross),
            "share_of_lines_in_main_certificate": decimal_text(duplicates[case.sheet_ref]),
            "added_to_total": False,
        }
        for case in project
        if case.sheet.kind != "contract_boq" and case not in series(project)
    ]
    present = [case.sheet.sequence or 0 for case in series(project)]
    last = max(present, default=0)
    settled = latest.settlement if latest else None
    return {
        "anon_id": anon_id,
        "latest_sheet": latest.sheet_ref if latest else None,
        "latest_sequence": latest.sheet.sequence if latest else None,
        "gross": decimal_text(settled.gross) if settled else None,
        "net": decimal_text(settled.net) if settled else None,
        "payments": decimal_text(settled.payments) if settled else None,
        "balance": decimal_text(settled.balance) if settled else None,
        "currency": CURRENCY,
        "label_status": latest.assessment.label_status if latest else "unresolved",
        "support": latest.assessment.support if latest else None,
        "other_sheets": partial,
        "certificates_missing": [n for n in range(1, last) if n not in present],
        "training_eligible": latest is not None and _reconciled(latest),
    }


def _document_rows(document: DocumentText, project: list[SheetCase]) -> tuple[list[Row], list[Row]]:
    planned: list[Row] = []
    checks: list[Row] = []
    contracts = [case for case in project if case.sheet.kind == "contract_boq"]
    if not contracts:
        return planned, checks
    schedule = payment_schedule(document.text)
    if schedule is not None:
        finals = [case.settlement.net for case in contracts if case.settlement.net]
        for index, amount in enumerate(schedule.installments, start=1):
            planned.append(
                {
                    "anon_id": document.anon_id,
                    "installment": index,
                    "amount": decimal_text(amount),
                    "currency": CURRENCY,
                    "planned_not_paid": True,
                    "schedule_total": decimal_text(schedule.stated_total),
                    "schedule_matches_contract": money(schedule.stated_total)
                    in {money(value) for value in finals},
                    "due_date": None,
                    "label_status": "provisional",
                    "training_eligible": False,
                    "source_sha256": document.source_sha256,
                }
            )
    numbers = printed_numbers(document.text)
    for case in contracts:
        totals = {
            kind: printed_in(money(row.amount.value), numbers)
            for kind in ("gross", "supervision", "net")
            if (row := case.sheet.one(kind)) is not None and row.amount.value is not None  # type: ignore[arg-type]
        }
        lines = [
            printed_in(money(line.value.value), numbers)
            for line in case.sheet.lines
            if line.value is not None and line.value.value is not None
        ]
        compared = [hit for hit in lines if hit is not None]
        if not any(totals.values()):
            continue
        checks.append(
            {
                "anon_id": document.anon_id,
                "sheet_ref": case.sheet_ref,
                "totals_printed": totals,
                "line_values_compared": len(compared),
                "line_values_printed": sum(compared),
                "independent_authorship": False,
                "source_sha256": document.source_sha256,
            }
        )
    return planned, checks
