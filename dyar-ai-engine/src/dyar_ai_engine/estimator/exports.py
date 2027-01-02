"""Private Excel deliverables for V1.1: canonical review and approved corrections."""

from __future__ import annotations

import os
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from dyar_ai_engine.canonical.__main__ import cmd_review_export, cmd_review_import
from dyar_ai_engine.estimator.corrections import approved_training_rows, load_approval, load_history
from dyar_ai_engine.estimator.storage import write_private
from dyar_ai_engine.estimator.types import BANNER, Estimate, EstimatorError

_DANGEROUS = ("=", "+", "-", "@", "\t", "\r")

CANONICAL_NAME = "DYAR_Canonical_Review.xlsx"
CORRECTIONS_NAME = "DYAR_Approved_Corrections.xlsx"


def _with_v3(fn):
    previous = os.environ.get("DYAR_ETL_VERSION")
    os.environ["DYAR_ETL_VERSION"] = "v3"
    try:
        return fn()
    finally:
        if previous is None:
            os.environ.pop("DYAR_ETL_VERSION", None)
        else:
            os.environ["DYAR_ETL_VERSION"] = previous


def export_canonical_review(artifact_root: Path, directory: Path | None = None) -> Path:
    """Write the existing 51 high-impact candidates. Decisions start empty."""
    result = _with_v3(lambda: cmd_review_export(artifact_root, limit=51, evidence=None))
    source = artifact_root / "canonical" / "DYAR_Canonical_Item_Review.xlsx"
    if not source.is_file():
        raise EstimatorError("تعذر إنشاء ملف مراجعة البنود.")
    target = (directory or artifact_root / "canonical") / CANONICAL_NAME
    write_private(target, source.read_bytes())
    _ = result
    return target


def import_canonical_review(artifact_root: Path, workbook: Path) -> dict[str, object]:
    payload = _with_v3(lambda: cmd_review_import(artifact_root, workbook))
    payload["auto_approved"] = 0
    return payload


def write_approved_corrections(estimate: Estimate, directory: Path) -> Path:
    approval = load_approval(directory)
    if not approval.approved:
        raise EstimatorError("لا يُصدَّر ملف تصحيحات التدريب قبل الاعتماد الصريح.")
    rows = approved_training_rows(directory, estimate)
    history = load_history(directory)
    path = directory / CORRECTIONS_NAME
    book = Workbook()
    guide = book.active
    guide.title = "تعليمات"
    _rtl(guide)
    guide.merge_cells("A1:F1")
    guide["A1"] = "تصحيحات معتمدة للتدريب — ليست تنبؤاً جديداً ولا مشروعاً ملفّقاً"
    guide["A1"].font = Font(bold=True, color="9C0006", size=14)
    guide["A2"] = (
        "كل صف يحتفظ بالقيمة الأصلية المتوقعة والقيمة المصححة والمراجع والسبب. "
        "لا يُعاد التدريب تلقائياً."
    )
    guide["A3"] = BANNER
    guide["A3"].fill = PatternFill("solid", fgColor="F4CCCC")
    sheet = book.create_sheet("التصحيحات المعتمدة")
    _rtl(sheet)
    headers = (
        "م",
        "البند",
        "كود البند",
        "الحقل",
        "القيمة الأصلية",
        "القيمة المصححة",
        "الإجراء",
        "السبب",
        "الوقت",
        "اعتماد التدريب",
    )
    for column, header in enumerate(headers, 1):
        cell = sheet.cell(1, column, header)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E79")
        cell.alignment = Alignment(horizontal="center", readingOrder=2)
    by_line = {line.line_id: line for line in estimate.lines}
    row = 2
    index = 1
    for event in history:
        if event.action not in {"correct", "add", "exclude"}:
            continue
        line = by_line.get(event.line_id or "")
        _text(sheet, row, 1, str(index))
        _text(sheet, row, 2, (line.description if line else event.line_id) or "—")
        _text(sheet, row, 3, (line.item_code if line else "") or "—")
        _text(sheet, row, 4, event.field or event.action)
        _safe(sheet, row, 5, event.old)
        _safe(sheet, row, 6, event.new)
        _text(sheet, row, 7, event.action)
        _text(sheet, row, 8, event.reason)
        _text(sheet, row, 9, event.at)
        _text(sheet, row, 10, "معتمد")
        row += 1
        index += 1
    if not history:
        _text(sheet, 2, 2, "لا توجد أحداث تصحيح")
    labels = book.create_sheet("تسميات التدريب")
    _rtl(labels)
    label_headers = (
        "التشغيل",
        "البند",
        "الكود",
        "البيان",
        "الوحدة",
        "الكمية",
        "سعر الوحدة",
        "الحالة",
        "الحقول المصححة",
    )
    for column, header in enumerate(label_headers, 1):
        cell = labels.cell(1, column, header)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E79")
    for index, item in enumerate(rows, start=2):
        _text(labels, index, 1, str(item["run_id"]))
        _text(labels, index, 2, str(item["line_id"]))
        _text(labels, index, 3, str(item["item_code"]))
        _text(labels, index, 4, str(item["description"]))
        _text(labels, index, 5, str(item["unit"]))
        _text(labels, index, 6, str(item["quantity"] or "غير معروف"))
        _text(labels, index, 7, str(item["unit_rate"] or "غير معروف"))
        _text(labels, index, 8, str(item["inclusion"]))
        _text(labels, index, 9, "، ".join(item["corrected_fields"]))
    book.save(path)
    path.chmod(0o600)
    return path


def _safe(sheet, row: int, column: int, value: object) -> None:
    text = "—" if value is None else str(value)
    _text(sheet, row, column, text)


def _rtl(sheet) -> None:
    sheet.sheet_view.rightToLeft = True


def _text(sheet, row: int, column: int, value: str) -> None:
    text = "" if value is None else str(value)
    cell = sheet.cell(row, column, text)
    if text.startswith(_DANGEROUS):
        cell.quotePrefix = True
        cell.value = text
    cell.alignment = Alignment(horizontal="right", wrap_text=True, readingOrder=2)
