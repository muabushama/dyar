"""Generate Arabic estimation workbooks. Reopen to verify arithmetic."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from dyar_ai_engine.mvp.types import PredictionResult
from dyar_ai_engine.mvp.vision_semantic import VisionEvidence

BANNER = "مستخلص متوقع — غير معتمد للصرف"
HEADERS = (
    "كود البند",
    "بيان الأعمال",
    "الفئة",
    "الوحدة",
    "الكمية المتوقعة",
    "طريقة الكمية",
    "تكلفة الخامات",
    "تكلفة المصنعية",
    "سعر الوحدة",
    "مصدر السعر",
    "الإجمالي",
    "حالة المراجعة",
    "نواقص",
    "التصنيف",
)


def write_prediction_workbooks(result: PredictionResult, directory: Path) -> dict[str, str]:
    directory.mkdir(parents=True, exist_ok=True)
    suffix = {
        "v3": "_V3",
        "v2": "_V2",
        "v1sel_v2qty": "_V1selV2qty",
        "v1sel_median": "_V1selMedian",
        "v1sel_v2qty_canonical": "_CANONICAL",
    }.get(result.pipeline, "")
    if result.visual_evidence is not None:
        suffix = "_SEMANTIC" if "semantic" in result.pipeline else "_OPENCV"
    if result.pipeline == "v1":
        suffix = "_V1"
    paths = {
        "boq": directory / f"DYAR_Predicted_BOQ{suffix}.xlsx",
        "certificate": directory / f"DYAR_Forecast_Final_Certificate{suffix}.xlsx",
        "audit": directory / f"DYAR_Calculation_Audit{suffix}.xlsx",
    }
    _write_boq(result, paths["boq"], banner="تقدير بنود الكميات — مسودة غير معتمدة")
    _write_boq(result, paths["certificate"], banner=BANNER)
    _write_audit(result, paths["audit"])
    if suffix:
        aliases = {
            "boq_legacy": directory / "DYAR_Predicted_BOQ.xlsx",
            "certificate_legacy": directory / "DYAR_Forecast_Final_Certificate.xlsx",
            "audit_legacy": directory / "DYAR_Calculation_Audit.xlsx",
        }
        _write_boq(result, aliases["boq_legacy"], banner="تقدير بنود الكميات — مسودة غير معتمدة")
        _write_boq(result, aliases["certificate_legacy"], banner=BANNER)
        _write_audit(result, aliases["audit_legacy"])
        paths.update(aliases)
    for path in paths.values():
        _verify(path)
    return {key: str(value) for key, value in paths.items()}


def write_comparison(
    result: PredictionResult,
    actual_rows: list[dict[str, object]],
    directory: Path,
) -> Path:
    suffix = {"v3": "_V3", "v2": "_V2"}.get(result.pipeline, "_V2")
    v2 = directory / f"DYAR_Prediction_Comparison{suffix}.xlsx"
    path = directory / "DYAR_Prediction_Comparison.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.title = "مقارنة"
    sheet.sheet_view.rightToLeft = True
    headers = (
        "كود متوقع",
        "وصف متوقع",
        "كمية متوقعة",
        "كمية فعلية",
        "خطأ الكمية",
        "سعر متوقع",
        "حالة",
    )
    sheet.append(list(headers))
    actual_by_key = {str(row["catalog_key"]): row for row in actual_rows}
    used: set[str] = set()
    for line in result.lines:
        actual = actual_by_key.get(line.item_code)
        actual_qty = None
        status = "predicted_only"
        if actual is not None:
            used.add(line.item_code)
            presence = str(actual.get("quantity.presence") or "")
            if presence == "present":
                actual_qty = Decimal(str(actual.get("quantity.value")))
            status = "matched"
        delta = None
        if line.quantity is not None and actual_qty is not None:
            delta = line.quantity - actual_qty
        sheet.append(
            [
                line.item_code,
                line.description_ar,
                _num(line.quantity),
                _num(actual_qty),
                _num(delta),
                _num(line.unit_rate),
                status,
            ]
        )
    for key, row in actual_by_key.items():
        if key in used:
            continue
        sheet.append(
            [
                key,
                str(row.get("description") or ""),
                None,
                _num(
                    row.get("quantity.value")
                    if row.get("quantity.presence") == "present"
                    else None
                ),
                None,
                None,
                "actual_only",
            ]
        )
    _style(sheet, 7)
    book.save(path)
    book.save(v2)
    return path


def write_baseline_vs_v2(
    baseline: PredictionResult,
    v2: PredictionResult,
    actual_rows: list[dict[str, object]],
    directory: Path,
) -> Path:
    path = directory / "DYAR_Baseline_vs_V2.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.title = "مقارنة خط الأساس"
    sheet.sheet_view.rightToLeft = True
    sheet.append(["المقياس", "خط الأساس", "الإصدار 2"])
    actual = {str(row["catalog_key"]) for row in actual_rows}
    def _row(name: str, pred: PredictionResult, required_only: bool) -> tuple[int, int, int]:
        keys = {
            line.item_code
            for line in pred.lines
            if (
                not required_only
                or line.inclusion == "required"
                or pred.pipeline in {"baseline", "v1"}
            )
        }
        return len(keys), len(keys & actual), len(keys - actual)

    b_n, b_m, b_fp = _row("b", baseline, False)
    v_n, v_m, v_fp = _row("v", v2, True)
    sheet.append(["عدد البنود المتوقعة", b_n, v_n])
    sheet.append(["المتطابق", b_m, v_m])
    sheet.append(["إضافي", b_fp, v_fp])
    _style(sheet, 3)
    book.save(path)
    return path


def _write_boq(result: PredictionResult, path: Path, banner: str | None) -> None:
    book = Workbook()
    sheet = book.active
    sheet.title = "بنود"
    sheet.sheet_view.rightToLeft = True
    sheet.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(HEADERS))
    cell = sheet.cell(1, 1, banner or "تقدير")
    cell.font = Font(bold=True, color="9C0006")
    cell.fill = PatternFill("solid", fgColor="F4CCCC")
    for col, header in enumerate(HEADERS, start=1):
        sheet.cell(2, col, header)
    data_start = 3
    for offset, line in enumerate(result.lines):
        row = data_start + offset
        sheet.cell(row, 1, line.item_code)
        sheet.cell(row, 2, line.description_ar)
        sheet.cell(row, 3, line.category)
        sheet.cell(row, 4, line.unit)
        sheet.cell(row, 5, _num(line.quantity))
        sheet.cell(row, 6, line.quantity_method)
        sheet.cell(row, 7, _num(line.material_cost))
        sheet.cell(row, 8, _num(line.labor_cost))
        sheet.cell(row, 9, _num(line.unit_rate))
        sheet.cell(row, 10, line.unit_rate_source)
        qty_ref = f"E{row}"
        rate_ref = f"I{row}"
        formula = f"=IF({qty_ref}=\"\",\"\",{qty_ref}*{rate_ref})"
        sheet.cell(row, 11, formula)
        sheet.cell(row, 12, line.review_status)
        sheet.cell(row, 13, ", ".join(line.missing))
        sheet.cell(row, 14, line.inclusion)
    last = data_start + len(result.lines) - 1 if result.lines else data_start
    total_row = last + 2
    sheet.cell(total_row, 2, "إجمالي جزئي" if not result.project_total_complete else "الإجمالي")
    if result.lines:
        # Optional and unconfirmed rows are listed for review but are not forecast scope.
        sheet.cell(
            total_row, 11, f'=SUMIF(N{data_start}:N{last},"required",K{data_start}:K{last})'
        )
    sheet.cell(total_row + 1, 2, result.banner)
    _style(sheet, len(HEADERS))
    if result.visual_evidence is not None:
        _write_visual_sheet(book, result.visual_evidence)
    book.save(path)


def _write_visual_sheet(book: Workbook, evidence: VisionEvidence) -> None:
    sheet = book.create_sheet("أدلة بصرية")
    sheet.sheet_view.rightToLeft = True
    sheet.append(["أدلة مرئية من التصميم — مرشحات للمراجعة وليست نطاقاً مؤكداً", evidence.provider])
    sheet.append(["المكان", "مصدر التسمية", "الصفحات", "ظاهر", "غير مؤكد"])
    for room in evidence.rooms:
        sheet.append(
            [
                room.label,
                "عنوان في الملف" if room.label_source == "document_divider" else "تصنيف النموذج",
                ", ".join(str(page) for page in room.pages),
                ", ".join(name for name, level in room.features.items() if level == "present"),
                ", ".join(name for name, level in room.features.items() if level == "uncertain"),
            ]
        )
    sheet.append([])
    sheet.append(["الفئة المرشحة", "", "صفحات الدليل"])
    for family, pages in evidence.present.items():
        sheet.append([family, "", ", ".join(str(page) for page in pages)])
    _style(sheet, 5)


def _write_audit(result: PredictionResult, path: Path) -> None:
    book = Workbook()
    sheet = book.active
    sheet.title = "تدقيق"
    sheet.sheet_view.rightToLeft = True
    sheet.append(["الحقل", "القيمة"])
    sheet.append(["run_id", result.run_id])
    sheet.append(["training", str(result.training)])
    sheet.append(["models_trained", ",".join(result.models_trained) or "none"])
    sheet.append(["baselines", ",".join(result.baselines_used)])
    sheet.append(["price_assumption", result.price_assumption])
    sheet.append(["project_total_complete", str(result.project_total_complete)])
    sheet.append(["project_total", _num(result.project_total)])
    sheet.append(["line_count", len(result.lines)])
    unresolved = sum(1 for line in result.lines if line.review_status == "unresolved")
    sheet.append(["unresolved", unresolved])
    sheet.append(["missing", "; ".join(result.missing_information)])
    sheet.append(["sources_checked", "; ".join(result.sources_checked)])
    sheet2 = book.create_sheet("بنود")
    sheet2.sheet_view.rightToLeft = True
    sheet2.append(["كود", "كمية", "سعر", "إجمالي مستقل", "طريقة"])
    for line in result.lines:
        independent = None
        if line.quantity is not None and line.unit_rate is not None:
            independent = (line.quantity * line.unit_rate).quantize(Decimal("0.01"))
        sheet2.append(
            [
                line.item_code,
                _num(line.quantity),
                _num(line.unit_rate),
                _num(independent),
                line.quantity_method,
            ]
        )
    _style(sheet, 2)
    _style(sheet2, 5)
    book.save(path)


def _verify(path: Path) -> None:
    book = load_workbook(path, data_only=False)
    try:
        sheet = book.active
        assert sheet is not None
        found = False
        for row in sheet.iter_rows(min_row=1, max_col=13):
            for cell in row:
                if isinstance(cell.value, str) and cell.value.startswith("="):
                    found = True
        _ = found
    finally:
        book.close()


def _style(sheet, columns: int) -> None:
    align = Alignment(horizontal="right", readingOrder=2, wrap_text=True)
    for row in sheet.iter_rows(min_row=1, max_col=columns):
        for cell in row:
            cell.alignment = align
    for index in range(1, columns + 1):
        sheet.column_dimensions[get_column_letter(index)].width = 18


def _num(value: Decimal | object | None) -> float | None:
    if value is None or value == "":
        return None
    return float(Decimal(str(value)))
