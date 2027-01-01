"""Finance recovery on synthetic workbooks. No company text, names or amounts."""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path

import pytest
from openpyxl import Workbook

from dyar_ai_engine.finance_recovery.__main__ import development_records, write_outputs
from dyar_ai_engine.finance_recovery.cost_list import CostSheet, build_cost_list
from dyar_ai_engine.finance_recovery.datasets import SheetCase, build_tables
from dyar_ai_engine.finance_recovery.documents import payment_schedule, printed_in, printed_numbers
from dyar_ai_engine.finance_recovery.owner_requests import owner_requests
from dyar_ai_engine.finance_recovery.sheet import date_from_text, payment_channel, read_sheet
from dyar_ai_engine.finance_recovery.support import assess, roll_forward, settle

HEADERS = [
    "م", "بيان الاعمال", "الوحده", "كميه التعاقد", "تكلفه خامه", "تكلفه مصنعيه",
    "سابق", "حالي", "اجمالي", "الفئه", "اجمالي تكلفه للوحده",
]  # fmt: skip
LINES = [("synthetic tiles", 10, 2, 3, 100), ("synthetic paint", 20, 0, 5, 40)]


def certificate(title="مستخلص 1", lines=LINES, payments=(300, 200), headers=HEADERS, costs=(7, 9)):
    sheet = Workbook().active
    sheet.title = title
    sheet.append(headers)
    sheet.append([None, "synthetic section"])
    for index, (text, contract, previous, current, rate) in enumerate(lines, start=1):
        row = sheet.max_row + 1
        values = [index, text, "م2", contract, *costs, previous, current]
        sheet.append([*values, f"=G{row}+H{row}", rate, f"=J{row}*I{row}"])
    sheet.append([None, "synthetic note: two coats, washable"])
    last = sheet.max_row
    total = last + 1
    sheet.append(["الاجمالي", *[None] * 9, f"=SUM(K3:K{last})"])
    sheet.append(["خصم 2%", *[None] * 9, f"=K{total}*0.02"])
    sheet.append(["الاجمالي بعد الخصم", *[None] * 9, f"=K{total}-K{total + 1}"])
    for amount in payments:
        sheet.append(["دفعه", *[None] * 9, amount])
    end = sheet.max_row
    sheet.append(["اجمالي الدفعات", *[None] * 9, f"=SUM(K{total + 3}:K{end})"])
    sheet.append(["المطلوب", *[None] * 9, f"=K{total + 2}-K{end + 1}"])
    return sheet


def case(sheet, anon_id="anon-a", ref="a/0", contract_file=False) -> SheetCase:
    found = read_sheet(sheet, contract_file=contract_file)
    assert found is not None
    return SheetCase(anon_id, ref, "0" * 64, found, assess(found), settle(found))


def test_notes_and_footer_rows_are_not_billable_lines() -> None:
    item = case(certificate())
    assert [line.description for line in item.sheet.lines] == [name for name, *_ in LINES]
    assert item.assessment.support == "is1"
    assert item.assessment.label_status == "derived"
    assert item.assessment.is1_total == Decimal("500")
    assert item.assessment.executed_gross == Decimal("700")


def test_settlement_is_recomputed_from_operands() -> None:
    settled = case(certificate()).settlement
    assert settled.discount == Decimal("14.00")
    assert settled.net == Decimal("686.00")
    assert settled.payments == Decimal("500")
    assert settled.balance == Decimal("186.00")
    assert settled.checks == {"net": True, "payments_total": True, "balance": True}


def test_blank_quantity_is_not_zero_and_drops_to_the_weaker_level() -> None:
    lines = [*LINES, ("synthetic door", 1, 0, None, 50)]
    item = case(certificate(lines=lines))
    assert item.assessment.support == "weaker_quantified_lines_only"
    assert item.assessment.is1_total is None
    assert item.assessment.label_status == "provisional"
    assert item.assessment.blank_lines == [5]
    tables = build_tables([item], []).rows
    assert tables["line_items"][-1]["label_status"] == "unresolved"
    assert tables["line_items"][-1]["earned_value"] is None
    assert not tables["certificates"][0]["training_eligible"]
    asked = owner_requests([item], tables)
    assert any(row["cell"] == "H5" and row["priority"] == 1 for row in asked)


def test_explicit_zero_is_a_value() -> None:
    lines = [*LINES, ("synthetic door", 1, 0, 0, None)]
    item = case(certificate(lines=lines))
    assert item.assessment.support == "is1"
    assert item.assessment.is1_total == Decimal("500")


def test_cached_total_alone_is_never_support() -> None:
    sheet = certificate(lines=[("synthetic tiles", 10, 0, None, 100)])
    cached = certificate(lines=[("synthetic tiles", 10, 0, None, 100)])
    total = next(row for row in range(1, 20) if sheet.cell(row, 1).value == "الاجمالي")
    cached.cell(total, 11).value = 0
    found = read_sheet(sheet)
    assert found is not None
    result = assess(found, cached)
    assert result.cached_matches is True
    assert result.support != "is1"


def test_value_typed_as_zero_is_a_conflict() -> None:
    sheet = certificate()
    sheet["K3"] = 0
    item = case(sheet)
    assert item.assessment.zeroed_lines == [3]
    assert item.assessment.footer_matches_lines is False
    assert item.assessment.label_status == "provisional"


def test_expected_and_requested_sheets_are_never_issued_certificates() -> None:
    expected = case(certificate(title="مستخلص 2 متوقع"))
    request = case(certificate(title="مطلوب"))
    assert (expected.sheet.kind, expected.assessment.label_status) == (
        "expected_certificate", "provisional",
    )  # fmt: skip
    assert (request.sheet.kind, request.assessment.label_status) == (
        "payment_request", "provisional",
    )  # fmt: skip


def test_contract_sheet_has_no_executed_support() -> None:
    item = case(certificate(), contract_file=True)
    assert item.assessment.support == "contract_only"
    assert item.assessment.is1_total is None
    assert item.assessment.contract_value == Decimal("1800")


def test_cumulative_certificates_and_payments_are_counted_once() -> None:
    later = [("synthetic tiles", 10, 5, 1, 100), ("synthetic paint", 20, 5, 5, 40)]
    first = case(certificate(), ref="a/0")
    second = case(certificate("مستخلص 3", later, payments=(300, 200, 300)), ref="a/1")
    partial = case(certificate("مستخلص 2 فقط", LINES[:1]), ref="a/2")
    tables = build_tables([first, second, partial], []).rows
    assert [row["amount"] for row in tables["payments"]] == ["300", "200", "300"]
    assert [row["label_status"] for row in tables["payments"]] == [
        "provisional", "actual", "provisional",
    ]  # fmt: skip
    rollup = tables["project_rollup"][0]
    assert rollup["gross"] == "1000"
    assert rollup["certificates_missing"] == [2]
    assert rollup["other_sheets"][0]["added_to_total"] is False
    assert rollup["other_sheets"][0]["share_of_lines_in_main_certificate"] == "1.0000"
    assert roll_forward(first.sheet, second.sheet)["previous_agrees"] == 2
    eligible = [row for row in tables["line_items"] if row["training_eligible"]]
    assert {row["sheet_ref"] for row in eligible} == {"a/1"}


def test_price_change_on_finished_work_is_measured() -> None:
    later = [("synthetic tiles", 10, 5, 0, 110), ("synthetic paint", 20, 5, 0, 40)]
    first = case(certificate(), ref="a/0")
    second = case(certificate("مستخلص 2", later), ref="a/1")
    row = build_tables([first, second], []).rows["certificate_roll_forward"][0]
    assert row["done_lines_repriced"] == 1
    assert row["repricing_effect"] == "50"


def test_cost_list_is_one_row_per_item_across_projects() -> None:
    sheets = [CostSheet(f"anon-{n}", f"{n}/0", case(certificate()).sheet) for n in "abc"]
    other = certificate(lines=LINES[:1], costs=(8, 9))
    sheets.append(CostSheet("anon-d", "d/0", case(other).sheet))
    rows, unresolved = build_cost_list(sheets)
    assert unresolved == {}
    by_name = {row["description_normalized"]: row for row in rows}
    assert by_name["synthetic paint"]["material_cost"] == "7"
    assert by_name["synthetic paint"]["project_count"] == 3
    assert by_name["synthetic paint"]["independent_observations"] == 1
    assert by_name["synthetic tiles"]["conflict"] is True
    assert by_name["synthetic tiles"]["material_cost"] is None
    assert {row["label_status"] for row in rows} == {"provisional"}


def test_repeated_header_over_costs_stays_unresolved_without_evidence() -> None:
    headers = [*HEADERS]
    headers[4] = headers[5] = headers[3]
    item = case(certificate(headers=headers))
    assert item.sheet.columns.repeated_contract_header
    rows, unresolved = build_cost_list([CostSheet("anon-a", "a/0", item.sheet)])
    assert rows == []
    assert list(unresolved) == ["a/0"]


def test_dates_need_a_year_and_skip_the_certificate_number() -> None:
    assert date_from_text("25 ديسمبر 2025") == "2025-12-25"
    assert date_from_text("ديسمبر") is None
    assert date_from_text("3/4/2025", day_first=True) == "2025-04-03"
    assert date_from_text("3/4", day_first=True) is None
    assert case(certificate("مستخلص 3 اكتوبر -2025")).sheet.title_date == "2025-10"
    assert payment_channel("synthetic") == "unspecified"


def test_document_numbers_match_exactly_and_schedules_are_planned() -> None:
    numbers = printed_numbers("total 1,234.50 and ٢٬٠٠٠ and 12")
    assert printed_in(Decimal("1234.50"), numbers) is True
    assert printed_in(Decimal("1234.51"), numbers) is False
    assert printed_in(Decimal("12"), numbers) is None
    schedule = payment_schedule("1,000 ج.م then 2,000 ج.م total 3,000 ج.م")
    assert schedule is not None
    assert schedule.stated_total == sum(schedule.installments)
    assert payment_schedule("1,000 ج.م then 2,000 ج.م total 3,500 ج.م") is None


def test_outputs_are_versioned_and_never_write_live_formulas(tmp_path: Path) -> None:
    from openpyxl import load_workbook

    item = case(certificate())
    tables = build_tables([item], [])
    request = {"priority": 1, "anon_id": "anon-a", "item": "=1+1"}
    manifest = write_outputs(tmp_path, tables, [request], {"projects_read": 1})
    stored = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    assert stored["version"] == manifest["version"] == "finance-recovery-v1"
    assert stored["files"]["certificates.jsonl"]["eligible_projects"] == 1
    sheet = load_workbook(tmp_path / "owner_requests.xlsx").active
    assert sheet["F2"].value == "'=1+1"


def test_reader_refuses_to_run_without_a_usable_lock(tmp_path: Path) -> None:
    with pytest.raises(RuntimeError, match="holdout lock"):
        development_records(tmp_path, "folder", tmp_path)
