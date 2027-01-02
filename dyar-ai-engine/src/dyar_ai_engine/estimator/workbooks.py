"""Arabic RTL workbooks. Unknown stays blank. Formulas are checked after reopen."""

from __future__ import annotations

import re
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.workbook.workbook import Workbook as WorkbookType
from openpyxl.worksheet.worksheet import Worksheet

from dyar_ai_engine.estimator.calc import multiply
from dyar_ai_engine.estimator.labels import (
    evidence_text,
    family,
    inclusion,
    method,
    number,
    rate_source,
    review,
    source_kind,
    unit,
)
from dyar_ai_engine.estimator.types import BANNER, Estimate, EstimateLine, EstimatorError

BOQ_NAME = "DYAR_BOQ.xlsx"
CERTIFICATE_NAME = "DYAR_Forecast_Certificate.xlsx"
AUDIT_NAME = "DYAR_Calculation_Audit.xlsx"
AUDIT_ALIAS = "DYAR_Estimation_Audit.xlsx"
COMPARISON_NAME = "DYAR_Comparison.xlsx"

HEADERS = (
    "م",
    "بيان الأعمال",
    "الوحدة",
    "الكمية المتوقعة",
    "تكلفة الخامات للوحدة",
    "تكلفة المصنعية للوحدة",
    "سعر الوحدة",
    "إجمالي البند",
    "مصدر التقدير",
    "حالة المراجعة",
    "نوع المصدر",
    "الدليل",
)
_DANGEROUS = ("=", "+", "-", "@", "\t", "\r")
_THIN = Border(
    left=Side(style="thin", color="D0D5DD"),
    right=Side(style="thin", color="D0D5DD"),
    top=Side(style="thin", color="D0D5DD"),
    bottom=Side(style="thin", color="D0D5DD"),
)
_HEAD = PatternFill("solid", fgColor="1F4E79")
_SECTION = PatternFill("solid", fgColor="D6E3F0")
_BANNER = PatternFill("solid", fgColor="F4CCCC")
_TOTAL = PatternFill("solid", fgColor="FFF2CC")


def _category_status(item) -> str:
    if item.complete:
        return "مكتمل"
    if not item.totals_complete:
        return "إجمالي جزئي"
    if item.split_missing_items:
        return "الإجمالي معروف · التقسيم غير معروف"
    return "الإجمالي معروف · يحتاج مراجعة"


def write_estimate_workbooks(estimate: Estimate, directory: Path) -> dict[str, Path]:
    paths = {
        "boq": directory / BOQ_NAME,
        "certificate": directory / CERTIFICATE_NAME,
        "audit": directory / AUDIT_NAME,
    }
    _write_boq(estimate, paths["boq"], certificate=False)
    _write_boq(estimate, paths["certificate"], certificate=True)
    _write_audit(estimate, paths["audit"])
    alias = directory / AUDIT_ALIAS
    if alias != paths["audit"]:
        alias.write_bytes(paths["audit"].read_bytes())
        alias.chmod(0o600)
        paths["audit_alias"] = alias
    for path in paths.values():
        path.chmod(0o600)
        if path.name != AUDIT_ALIAS:
            verify_workbook(path, estimate)
    return paths


def write_comparison(
    estimate: Estimate,
    actual_rows: list[dict[str, object]],
    directory: Path,
) -> Path:
    """Evaluation only. Never produced for a new project without left-out actuals."""
    path = directory / COMPARISON_NAME
    book = Workbook()
    sheet = book.active
    sheet.title = "مقارنة"
    _sheet(sheet)
    sheet["A1"] = "مقارنة تقييم فقط — ليست مستخلصاً ولا عرض سعر"
    sheet["A1"].font = Font(bold=True, color="9C0006")
    headers = (
        "كود البند",
        "البيان المتوقع",
        "الكمية المتوقعة",
        "الكمية الفعلية",
        "فرق الكمية",
        "سعر الوحدة المتوقع",
        "الحالة",
    )
    for col, header in enumerate(headers, start=1):
        _header(sheet, 3, col, header)
    actual = {str(row["catalog_key"]): row for row in actual_rows}
    used: set[str] = set()
    row = 4
    for line in estimate.lines:
        found = actual.get(line.item_code)
        actual_qty = _actual_qty(found) if found else None
        status = "متوقع فقط"
        if found is not None:
            used.add(line.item_code)
            status = "متطابق"
        _text(sheet, row, 1, line.item_code)
        _text(sheet, row, 2, line.description)
        _number(sheet, row, 3, line.quantity)
        _number(sheet, row, 4, actual_qty)
        if line.quantity is not None and actual_qty is not None:
            sheet.cell(row, 5, f"=C{row}-D{row}")
        _number(sheet, row, 6, line.unit_rate)
        _text(sheet, row, 7, status)
        row += 1
    for key, found in actual.items():
        if key in used:
            continue
        _text(sheet, row, 1, key)
        _text(sheet, row, 2, str(found.get("description") or ""))
        _number(sheet, row, 4, _actual_qty(found))
        _text(sheet, row, 7, "فعلي فقط")
        row += 1
    _widths(sheet, (28, 46, 16, 16, 14, 18, 14))
    book.save(path)
    path.chmod(0o600)
    return path


def verify_workbook(path: Path, estimate: Estimate) -> None:
    book = load_workbook(path, data_only=False)
    try:
        if path.name == AUDIT_NAME:
            _verify_audit(book, estimate)
            return
        sheet = book[book.sheetnames[0]]
        if sheet.sheet_view.rightToLeft is not True:
            raise EstimatorError("ملف الإكسل ليس من اليمين إلى اليسار.")
        values = _evaluate(sheet)
        required = [line for line in estimate.lines if line.inclusion == "required"]
        for line in required:
            cell = _find_line(sheet, line.line_id)
            if cell is None:
                raise EstimatorError("بند مطلوب غير موجود في ملف الإكسل.")
            formula = sheet.cell(cell, 8).value
            expected = multiply(line.quantity, line.unit_rate)
            got = values.get((sheet.title, 8, cell))
            if expected is None:
                if got not in (None, ""):
                    raise EstimatorError("قيمة بند غير معروف ظهرت كرقم في ملف الإكسل.")
            elif got != expected:
                raise EstimatorError("قيمة بند في ملف الإكسل لا تطابق حساب المحرك.")
            if not (isinstance(formula, str) and formula.startswith("=")):
                raise EstimatorError("إجمالي البند يجب أن يكون معادلة.")
        total_cell = _find_label(sheet, "إجمالي المشروع")
        if total_cell is None:
            total_cell = _find_label(sheet, "إجمالي جزئي")
        if total_cell is None:
            raise EstimatorError("صف إجمالي المشروع غير موجود.")
        got_total = values.get((sheet.title, 8, total_cell))
        expected_total = estimate.totals.project_total
        if expected_total is None:
            if got_total not in (None, "", Decimal("0")):
                raise EstimatorError("الإجمالي غير المعروف ظهر كرقم.")
        elif got_total != expected_total:
            raise EstimatorError("إجمالي المشروع في ملف الإكسل لا يطابق حساب المحرك.")
        if path.name == CERTIFICATE_NAME:
            banner = str(sheet["A1"].value or "")
            if BANNER not in banner:
                raise EstimatorError("المستخلص المتوقع لا يحمل التنبيه المطلوب.")
            for label in ("الدفعات الفعلية", "الخصومات", "التغييرات"):
                row = _find_label(sheet, label)
                if row is None or str(sheet.cell(row, 3).value) != "غير معروف":
                    raise EstimatorError("قيمة غير معروفة في المستخلص كُتبت بشكل غير صحيح.")
        _assert_safe_text(book)
    finally:
        book.close()


def _write_boq(estimate: Estimate, path: Path, *, certificate: bool) -> None:
    book = Workbook()
    sheet = book.active
    sheet.title = "المستخلص المتوقع" if certificate else "جدول الكميات"
    _sheet(sheet)
    last_col = len(HEADERS)
    sheet.merge_cells(start_row=1, start_column=1, end_row=1, end_column=last_col)
    banner = BANNER if certificate else "جدول كميات متوقع — مسودة غير معتمدة"
    sheet["A1"] = banner
    sheet["A1"].font = Font(bold=True, color="9C0006", size=14)
    sheet["A1"].fill = _BANNER
    sheet.merge_cells(start_row=2, start_column=1, end_row=2, end_column=last_col)
    sheet["A2"] = f"المشروع: {estimate.project_name}"
    sheet["A3"] = "تكاليف الخامات والمصنعية للوحدة الواحدة، وليست إجمالي البند."
    for col, header in enumerate(HEADERS, start=1):
        _header(sheet, 5, col, header)
    row = 6
    required = [line for line in estimate.lines if line.inclusion == "required"]
    row, value_cells = _write_groups(sheet, required, row)
    total_row = row + 1
    label = "إجمالي المشروع" if estimate.totals.complete else "إجمالي جزئي"
    sheet.cell(total_row, 2, label).font = Font(bold=True)
    sheet.cell(total_row, 2).fill = _TOTAL
    if value_cells:
        refs = ",".join(f"H{item}" for item in value_cells)
        sheet.cell(total_row, 8, f'=IF(COUNT({refs})=0,"",SUM({refs}))')
    else:
        sheet.cell(total_row, 8, None)
    _number_format(sheet.cell(total_row, 8), money=True)
    note_row = total_row + 1
    sheet.cell(
        note_row,
        2,
        "الإجمالي يجمع البنود المطلوبة المسعّرة فقط. البنود غير المعروفة لا تُحسب صفراً.",
    )
    if certificate:
        unknown_row = note_row + 2
        for offset, label_ar in enumerate(("الدفعات الفعلية", "الخصومات", "التغييرات")):
            sheet.cell(unknown_row + offset, 2, label_ar)
            sheet.cell(unknown_row + offset, 3, "غير معروف")
        sheet.cell(unknown_row + 3, 2, BANNER)
    _category_sheet(book, estimate)
    _review_sheet(book, estimate)
    _widths(sheet, (8, 46, 12, 16, 20, 22, 14, 16, 28, 16, 16, 36))
    sheet.freeze_panes = "A6"
    sheet.auto_filter.ref = f"A5:L{max(5, row - 1)}"
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToPage = True
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.oddHeader.right.text = estimate.project_name
    book.save(path)


def _write_groups(
    sheet: Worksheet, lines: list[EstimateLine], row: int
) -> tuple[int, list[int]]:
    value_cells: list[int] = []
    number_in_group = 1
    for category in dict.fromkeys(line.category for line in lines):
        sheet.merge_cells(start_row=row, start_column=1, end_row=row, end_column=len(HEADERS))
        cell = sheet.cell(row, 1, family(category))
        cell.font = Font(bold=True)
        cell.fill = _SECTION
        row += 1
        start = row
        members = [line for line in lines if line.category == category]
        for line in members:
            _text(sheet, row, 1, line.line_id)
            _text(sheet, row, 2, line.description)
            _text(sheet, row, 3, unit(line.unit))
            _number(sheet, row, 4, line.quantity)
            _number(sheet, row, 5, line.material_cost, money=True)
            _number(sheet, row, 6, line.labor_cost, money=True)
            _number(sheet, row, 7, line.unit_rate, money=True)
            sheet.cell(row, 8, f'=IF(OR(D{row}="",G{row}=""),"",ROUND(D{row}*G{row},2))')
            _number_format(sheet.cell(row, 8), money=True)
            source = f"{method(line.quantity_method)} · {rate_source(line.rate_source)}"
            _text(sheet, row, 9, source)
            _text(sheet, row, 10, review(line.review_status))
            _text(sheet, row, 11, source_kind(line.quantity_method, line.review_status))
            _text(sheet, row, 12, evidence_text(line.evidence))
            if line.quantity is not None and line.unit_rate is not None:
                value_cells.append(row)
            row += 1
            number_in_group += 1
        sheet.cell(row, 2, f"إجمالي {family(category)}")
        if row > start:
            sheet.cell(row, 8, f'=IF(COUNT(H{start}:H{row - 1})=0,"",SUM(H{start}:H{row - 1}))')
        _number_format(sheet.cell(row, 8), money=True)
        row += 1
        _ = number_in_group
    return row, value_cells


def _category_sheet(book: WorkbookType, estimate: Estimate) -> None:
    sheet = book.create_sheet("إجماليات الفئات")
    _sheet(sheet)
    headers = (
        "الفئة",
        "الإجمالي المسعّر",
        "بنود لها إجمالي",
        "بنود غير مكتملة",
        "تقسيم غير معروف",
        "الحالة",
    )
    for col, header in enumerate(headers, start=1):
        _header(sheet, 1, col, header)
    for index, item in enumerate(estimate.totals.categories, start=2):
        _text(sheet, index, 1, family(item.category))
        _number(sheet, index, 2, item.priced_total, money=True)
        _number(sheet, index, 3, Decimal(item.priced_items))
        _number(sheet, index, 4, Decimal(item.incomplete_items))
        _number(sheet, index, 5, Decimal(item.split_missing_items))
        _text(sheet, index, 6, _category_status(item))
    _widths(sheet, (22, 18, 16, 16, 16, 28))


def _review_sheet(book: WorkbookType, estimate: Estimate) -> None:
    sheet = book.create_sheet("بنود للمراجعة")
    _sheet(sheet)
    sheet["A1"] = "بنود اختيارية أو غير مؤكدة — خارج إجمالي المشروع"
    for col, header in enumerate(HEADERS, start=1):
        _header(sheet, 3, col, header)
    row = 4
    others = [line for line in estimate.lines if line.inclusion != "required"]
    for line in others:
        _text(sheet, row, 1, line.line_id)
        _text(sheet, row, 2, line.description)
        _text(sheet, row, 3, unit(line.unit))
        _number(sheet, row, 4, line.quantity)
        _number(sheet, row, 5, line.material_cost, money=True)
        _number(sheet, row, 6, line.labor_cost, money=True)
        _number(sheet, row, 7, line.unit_rate, money=True)
        sheet.cell(row, 8, f'=IF(OR(D{row}="",G{row}=""),"",ROUND(D{row}*G{row},2))')
        _text(sheet, row, 9, inclusion(line.inclusion))
        _text(sheet, row, 10, review(line.review_status))
        _text(sheet, row, 11, source_kind(line.quantity_method, line.review_status))
        _text(sheet, row, 12, evidence_text(line.evidence))
        row += 1
    _widths(sheet, (8, 46, 12, 16, 20, 22, 14, 16, 18, 16, 16, 36))


def _write_audit(estimate: Estimate, path: Path) -> None:
    book = Workbook()
    sheet = book.active
    sheet.title = "تدقيق الحساب"
    _sheet(sheet)
    rows = (
        ("رقم التشغيل", estimate.run_id),
        ("المشروع", estimate.project_name),
        ("الاستراتيجية", estimate.strategy.name),
        ("إصدار الاستراتيجية", estimate.strategy.version),
        ("إصدار البيانات", estimate.strategy.data_version),
        ("بصمة الإعداد", estimate.strategy.config_sha256),
        ("إصدار المحرك", estimate.strategy.engine_version),
        ("المشروع المستبعد", estimate.excluded_project or "لا يوجد"),
        ("عدد البنود", str(len(estimate.lines))),
        ("البنود المطلوبة", str(estimate.totals.required_items)),
        ("البنود المسعّرة", str(estimate.totals.priced_items)),
        ("البنود غير المكتملة", str(estimate.totals.unresolved_items)),
        ("الإجمالي", number(estimate.totals.project_total, money=True)),
        ("اكتمال الإجمالي", "مكتمل" if estimate.totals.complete else "جزئي"),
        ("التنبيه", BANNER),
    )
    sheet["A1"] = "الحقل"
    sheet["B1"] = "القيمة"
    _header(sheet, 1, 1, "الحقل")
    _header(sheet, 1, 2, "القيمة")
    for index, (label, value) in enumerate(rows, start=2):
        _text(sheet, index, 1, label)
        _text(sheet, index, 2, value)
    lines = book.create_sheet("البنود")
    _sheet(lines)
    headers = (
        "رقم البند",
        "الكمية",
        "سعر الوحدة",
        "حاصل الضرب",
        "قيمة المحرك",
        "طريقة الكمية",
        "مصدر السعر",
        "نوع المصدر",
        "الدليل",
    )
    for col, header in enumerate(headers, start=1):
        _header(lines, 1, col, header)
    for index, line in enumerate(estimate.lines, start=2):
        _text(lines, index, 1, line.line_id)
        _number(lines, index, 2, line.quantity)
        _number(lines, index, 3, line.unit_rate, money=True)
        lines.cell(index, 4, f'=IF(OR(B{index}="",C{index}=""),"",ROUND(B{index}*C{index},2))')
        _number(lines, index, 5, line.line_value, money=True)
        _text(lines, index, 6, method(line.quantity_method))
        _text(lines, index, 7, rate_source(line.rate_source))
        _text(lines, index, 8, source_kind(line.quantity_method, line.review_status))
        _text(lines, index, 9, evidence_text(line.evidence))
    docs = book.create_sheet("المستندات")
    _sheet(docs)
    for col, header in enumerate(("الدور", "الاسم المعروض", "الصفحات", "المقروء"), start=1):
        _header(docs, 1, col, header)
    for index, document in enumerate(estimate.documents, start=2):
        _text(docs, index, 1, document.role)
        _text(docs, index, 2, document.display_name)
        _number(docs, index, 3, None if document.pages is None else Decimal(document.pages))
        _number(
            docs, index, 4, None if document.pages_read is None else Decimal(document.pages_read)
        )
    _widths(sheet, (24, 56))
    _widths(lines, (14, 14, 14, 16, 16, 24, 28, 16, 36))
    _widths(docs, (16, 36, 12, 12))
    book.save(path)


def _verify_audit(book: WorkbookType, estimate: Estimate) -> None:
    sheet = book["البنود"]
    values = _evaluate(sheet)
    for index, line in enumerate(estimate.lines, start=2):
        got = values.get((sheet.title, 4, index))
        if line.line_value is None:
            if got not in (None, ""):
                raise EstimatorError("تدقيق بند غير معروف أظهر رقماً.")
        elif got != line.line_value:
            raise EstimatorError("تدقيق البند لا يطابق حساب المحرك.")
    _assert_safe_text(book)


def _evaluate(sheet: Worksheet) -> dict[tuple[str, int, int], Decimal | str | None]:
    cache: dict[tuple[str, int, int], Decimal | str | None] = {}

    def cell(col: int, row: int) -> Decimal | str | None:
        key = (sheet.title, col, row)
        if key in cache:
            return cache[key]
        value = sheet.cell(row, col).value
        if isinstance(value, str) and value.startswith("="):
            cache[key] = _eval_formula(value[1:], cell)
        elif isinstance(value, (int, float, Decimal)):
            cache[key] = Decimal(str(value))
        elif value in (None, ""):
            cache[key] = None
        else:
            cache[key] = str(value)
        return cache[key]

    for row in sheet.iter_rows():
        for item in row:
            cell(item.column, item.row)
    return cache


def _eval_formula(expr: str, cell) -> Decimal | str | None:
    expr = expr.replace(" ", "")
    if expr.startswith("IF(OR("):
        match = re.fullmatch(
            r'IF\(OR\(([A-Z]+)(\d+)="",([A-Z]+)(\d+)=""\),"",ROUND\(([A-Z]+)(\d+)\*([A-Z]+)(\d+),2\)\)',
            expr,
        )
        if not match:
            raise EstimatorError("معادلة غير مدعومة في ملف الإكسل.")
        left = cell(_col(match.group(1)), int(match.group(2)))
        right = cell(_col(match.group(3)), int(match.group(4)))
        if left in (None, "") or right in (None, ""):
            return None
        product = Decimal(str(left)) * Decimal(str(right))
        return product.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if expr.startswith("IF(COUNT("):
        match = re.fullmatch(r'IF\(COUNT\((.+?)\)=0,"",SUM\((.+?)\)\)', expr)
        if not match or match.group(1) != match.group(2):
            raise EstimatorError("معادلة إجمالي غير مدعومة في ملف الإكسل.")
        numbers = [value for value in _range_values(match.group(1), cell) if value is not None]
        return sum(numbers, Decimal("0")) if numbers else None
    if expr.startswith("ROUND("):
        match = re.fullmatch(r"ROUND\(([A-Z]+)(\d+)\*([A-Z]+)(\d+),2\)", expr)
        if not match:
            raise EstimatorError("معادلة تقريب غير مدعومة.")
        left = cell(_col(match.group(1)), int(match.group(2)))
        right = cell(_col(match.group(3)), int(match.group(4)))
        if left in (None, "") or right in (None, ""):
            return None
        return (Decimal(str(left)) * Decimal(str(right))).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
    raise EstimatorError("معادلة غير مدعومة في ملف الإكسل.")


def _range_values(spec: str, cell) -> list[Decimal | None]:
    values: list[Decimal | None] = []
    for part in spec.split(","):
        if ":" in part:
            start, end = part.split(":")
            col = _col(re.match(r"[A-Z]+", start).group(0))  # type: ignore[union-attr]
            first = int(re.search(r"\d+", start).group(0))  # type: ignore[union-attr]
            last = int(re.search(r"\d+", end).group(0))  # type: ignore[union-attr]
            for row in range(first, last + 1):
                value = cell(col, row)
                values.append(None if value in (None, "") else Decimal(str(value)))
        else:
            col = _col(re.match(r"[A-Z]+", part).group(0))  # type: ignore[union-attr]
            row = int(re.search(r"\d+", part).group(0))  # type: ignore[union-attr]
            value = cell(col, row)
            values.append(None if value in (None, "") else Decimal(str(value)))
    return values


def _find_line(sheet: Worksheet, line_id: str) -> int | None:
    for row in range(1, sheet.max_row + 1):
        if sheet.cell(row, 1).value == line_id:
            return row
    return None


def _find_label(sheet: Worksheet, label: str) -> int | None:
    for row in range(1, sheet.max_row + 1):
        if sheet.cell(row, 2).value == label:
            return row
    return None


def _assert_safe_text(book: WorkbookType) -> None:
    for sheet in book.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                value = cell.value
                risky = (
                    isinstance(value, str)
                    and value.startswith(_DANGEROUS)
                    and not value.startswith("=")
                )
                if risky and not cell.quotePrefix:
                    raise EstimatorError("نص قد يُقرأ كمعادلة لم يُحمَ.")


def _actual_qty(row: dict[str, object] | None) -> Decimal | None:
    if not row or str(row.get("quantity.presence") or "") != "present":
        return None
    value = row.get("quantity.value")
    return None if value in (None, "") else Decimal(str(value))


def _sheet(sheet: Worksheet) -> None:
    sheet.sheet_view.rightToLeft = True
    sheet.sheet_view.showGridLines = False
    sheet.page_setup.paperSize = sheet.PAPERSIZE_A4
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_setup.horizontalCentered = True
    sheet.print_title_rows = "1:5"
    sheet.page_setup.orientation = "landscape"
    sheet.oddFooter.center.text = BANNER


def _header(sheet: Worksheet, row: int, col: int, text: str) -> None:
    cell = sheet.cell(row, col, text)
    cell.font = Font(bold=True, color="FFFFFF")
    cell.fill = _HEAD
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = _THIN


def _text(sheet: Worksheet, row: int, col: int, value: str) -> None:
    text = "" if value is None else str(value)
    cell = sheet.cell(row, col, text)
    if text.startswith(_DANGEROUS):
        cell.quotePrefix = True
        cell.value = text
    cell.alignment = Alignment(
        horizontal="right", vertical="center", wrap_text=True, readingOrder=2
    )
    cell.border = _THIN


def _number(
    sheet: Worksheet, row: int, col: int, value: Decimal | None, *, money: bool = False
) -> None:
    cell = sheet.cell(row, col, None if value is None else value)
    _number_format(cell, money=money)
    cell.alignment = Alignment(horizontal="left", vertical="center")
    cell.border = _THIN


def _number_format(cell, *, money: bool) -> None:
    cell.number_format = "#,##0.00" if money else "#,##0.###"
    cell.alignment = Alignment(horizontal="left", vertical="center")


def _widths(sheet: Worksheet, widths: tuple[int, ...]) -> None:
    for index, width in enumerate(widths, start=1):
        sheet.column_dimensions[get_column_letter(index)].width = width
    sheet.row_dimensions[1].height = 24
    sheet.auto_filter.ref = None if sheet.auto_filter.ref is None else sheet.auto_filter.ref


def _col(letter: str) -> int:
    value = 0
    for char in letter:
        value = value * 26 + ord(char) - 64
    return value
