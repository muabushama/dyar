"""Turn every unresolved value into one exact question for the owner."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from dyar_ai_engine.etl.safe_calc import cell_coord
from dyar_ai_engine.finance_recovery.datasets import SheetCase, latest_certificate, series

Row = dict[str, Any]


def owner_requests(cases: list[SheetCase], tables: dict[str, list[Row]]) -> list[Row]:
    rows: list[Row] = []

    def ask(case: SheetCase, cell: str, item: str, problem: str, supply: str, priority: int):
        rows.append(
            {
                "priority": priority,
                "anon_id": case.anon_id,
                "sheet_ref": case.sheet_ref,
                "sheet": case.sheet.title.strip(),
                "cell": cell,
                "item": item,
                "problem": problem,
                "supply": supply,
            }
        )

    by_project: dict[str, list[SheetCase]] = defaultdict(list)
    for case in cases:
        by_project[case.anon_id].append(case)
        sheet, result = case.sheet, case.assessment
        lines = {line.row: line for line in sheet.lines}
        executed, completion = sheet.columns.executed, sheet.columns.get("completion")
        for row in result.blank_lines:
            cell = cell_coord(executed, row) if executed else str(row)
            ask(
                case, cell, lines[row].description,
                "Executed quantity is blank.",
                "The quantity executed in this certificate. Write 0 if none was executed.", 1,
            )  # fmt: skip
        for row in sorted(set(result.unvalued_lines) - set(result.blank_lines)):
            line = lines[row]
            blanks = [
                cell
                for operand in (line.cumulative_qty, line.rate, line.completion)
                if operand is not None
                for cell in operand.blank_operands
            ]
            if completion and line.completion is None:
                blanks.append(cell_coord(completion, row))
            ask(
                case, ", ".join(sorted(set(blanks))) or str(row), line.description,
                "A cell used by this line's cumulative value is blank.",
                "The missing number. Write 0 if it is really zero.", 1,
            )  # fmt: skip
        for row in result.value_conflict_lines:
            line = lines[row]
            zeroed = row in result.zeroed_lines
            ask(
                case, line.value.cell if line.value else str(row), line.description,
                "The value was typed as 0, but quantity and rate are not 0."
                if zeroed
                else "The value differs from quantity times rate.",
                "Say if the client is charged for this line, and the correct value.", 1,
            )  # fmt: skip
        if sheet.kind == "contract_boq":
            for line in sheet.lines:
                if line.contract_qty is None:
                    ask(
                        case, cell_coord(sheet.columns.get("contract_qty") or 4, line.row),
                        line.description, "Contracted quantity is blank.",
                        "The contracted quantity, or say that the line is not in the contract.", 3,
                    )  # fmt: skip
        if sheet.kind == "expected_certificate":
            ask(
                case, "", "", "The sheet title says the certificate is expected, not issued.",
                "The issued certificate, or confirm that this one was issued unchanged.", 1,
            )  # fmt: skip
        if sheet.kind == "payment_request":
            ask(
                case, "", "", "This sheet is a payment request, not a certificate.",
                "Say if it was approved and in which certificate it was billed.", 2,
            )  # fmt: skip
        if sheet.kind != "contract_boq" and not sheet.title_date:
            ask(
                case, "", "", "The sheet title has no full date.",
                "The issue date of this certificate.", 2,
            )  # fmt: skip
    for anon_id in sorted(by_project):
        project = by_project[anon_id]
        latest = latest_certificate(project)
        if latest is None:
            ask(
                project[0], "", "", "No certificate exists for this project in the files.",
                "All issued certificates.", 1,
            )  # fmt: skip
            continue
        present = {case.sheet.sequence for case in series(project)}
        missing = [n for n in range(1, latest.sheet.sequence or 1) if n not in present]
        if missing:
            numbers = ", ".join(map(str, missing))
            ask(
                latest, "", "", f"Certificates not in the files: {numbers}.",
                "The missing certificate workbooks.", 2,
            )  # fmt: skip
        if not any(case.sheet.kind == "contract_boq" for case in project):
            ask(
                latest, "", "", "No contract BOQ was found in the files.",
                "The signed contract BOQ and its total.", 2,
            )  # fmt: skip
        payments = [row for row in tables["payments"] if row["anon_id"] == anon_id]
        groups = (
            ([p for p in payments if p["undated_repeat_of_same_amount"]],
             "The same amount is listed more than once without a date.",
             "Confirm that these are separate payments, with their dates.", 1),
            ([p for p in payments if not p["payment_date"]
              and not p["undated_repeat_of_same_amount"]],
             "The payment has no full date.", "The payment date.", 2),
            ([p for p in payments if p["channel"] == "materials_purchase"],
             "The note says this was a materials purchase, not money received.",
             "Say if the client bought the materials and if the amount reduces the balance.", 2),
        )  # fmt: skip
        for group, problem, supply, priority in groups:
            for ref in sorted({row["sheet_ref"] for row in group}):
                case = next(item for item in project if item.sheet_ref == ref)
                cells = ", ".join(row["cell"] for row in group if row["sheet_ref"] == ref)
                ask(case, cells, "", problem, supply, priority)
        if any(row["anon_id"] == anon_id for row in tables["additional_work"]):
            count = sum(row["anon_id"] == anon_id for row in tables["additional_work"])
            ask(
                latest, "", "", f"{count} lines look like additional work with no approval.",
                "The signed variation orders, or say which lines were approved.", 2,
            )  # fmt: skip
        for row in tables["certificate_roll_forward"]:
            if row["anon_id"] == anon_id and row["done_lines_repriced"]:
                case = next(item for item in project if item.sheet_ref == row["to_sheet"])
                ask(
                    case, "", "",
                    f"{row['done_lines_repriced']} lines with work already done have a new rate"
                    f" since certificate {row['from_sequence']}.",
                    "The approved price change, and the date it took effect.", 2,
                )  # fmt: skip
    return sorted(rows, key=lambda row: (row["priority"], row["anon_id"], row["sheet_ref"]))
