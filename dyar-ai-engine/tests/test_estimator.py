"""Synthetic estimator tests. No company files."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pandas as pd
from openpyxl import load_workbook
from pypdf import PdfWriter

from dyar_ai_engine.estimator.corrections import approved_training_rows, load_approval, record
from dyar_ai_engine.estimator.intake import Upload, sniff
from dyar_ai_engine.estimator.numbers import parse_optional_number
from dyar_ai_engine.estimator.service import EstimateRequest, estimate, open_run
from dyar_ai_engine.estimator.types import EstimatorError
from dyar_ai_engine.estimator.workbooks import CERTIFICATE_NAME, verify_workbook
from dyar_ai_engine.mvp.infer import extract_inference


def _tiny_etl(root: Path) -> None:
    directory = root / "etl" / "v3"
    directory.mkdir(parents=True)
    catalog = pd.DataFrame(
        [
            {
                "catalog_key": "paint|nospec|m2|d:aaa",
                "family": "paint",
                "spec": "",
                "description_normalized": "دهان حوائط",
                "unit": "m2",
                "match_status": "unmatched",
            },
            {
                "catalog_key": "door|nospec|pcs|d:ccc",
                "family": "door",
                "spec": "",
                "description_normalized": "باب خشب",
                "unit": "pcs",
                "match_status": "unmatched",
            },
        ]
    )
    contracted = pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": "paint|nospec|m2|d:aaa",
                "quantity.presence": "present",
                "quantity.value": "10",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "paint|nospec|m2|d:aaa",
                "quantity.presence": "present",
                "quantity.value": "20",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": "door|nospec|pcs|d:ccc",
                "quantity.presence": "present",
                "quantity.value": "4",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "door|nospec|pcs|d:ccc",
                "quantity.presence": "present",
                "quantity.value": "6",
            },
        ]
    )
    prices = pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": "paint|nospec|m2|d:aaa",
                "amount.presence": "present",
                "amount.value": "50",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "paint|nospec|m2|d:aaa",
                "amount.presence": "present",
                "amount.value": "70",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": "door|nospec|pcs|d:ccc",
                "amount.presence": "present",
                "amount.value": "1000",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "door|nospec|pcs|d:ccc",
                "amount.presence": "present",
                "amount.value": "1200",
            },
        ]
    )
    catalog.to_parquet(directory / "boq_catalog.parquet", index=False)
    contracted.to_parquet(directory / "contracted_quantities.parquet", index=False)
    prices.to_parquet(directory / "price_history.parquet", index=False)


def _pdf(path: Path) -> Path:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def test_estimate_records_data_version_and_writes_checked_workbooks(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    drawing = _pdf(tmp_path / "plan.pdf")
    result = estimate(
        EstimateRequest.from_paths(
            tmp_path,
            project_name="مشروع تجريبي",
            drawings=[drawing],
            synthetic=True,
        )
    )
    assert result.strategy.data_version == "v3"
    assert result.strategy.name == "v1sel_median"
    assert result.lines
    assert result.banner == "مستخلص متوقع — غير معتمد للصرف"
    run = tmp_path / "estimates" / result.run_id
    assert (run / "estimate.json").is_file()
    assert (run / "DYAR_BOQ.xlsx").is_file()
    assert (run / "DYAR_Calculation_Audit.xlsx").is_file()
    assert (run / "DYAR_Estimation_Audit.xlsx").is_file()
    book = load_workbook(run / CERTIFICATE_NAME)
    assert "غير معتمد للصرف" in str(book.active["A1"].value)
    verify_workbook(run / CERTIFICATE_NAME, result)
    reopened = open_run(tmp_path, result.run_id)
    assert reopened.totals.project_total == result.totals.project_total


def test_correction_recalculates_and_is_not_training_data(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    result = estimate(
        EstimateRequest.from_paths(tmp_path, drawings=[_pdf(tmp_path / "plan.pdf")], synthetic=True)
    )
    line = next(item for item in result.lines if item.quantity is not None)
    directory = tmp_path / "estimates" / result.run_id
    updated = record(
        directory,
        result,
        action="correct",
        reason="مراجعة الكمية",
        line_id=line.line_id,
        field="quantity",
        new="3",
    )
    changed = next(item for item in updated.lines if item.line_id == line.line_id)
    assert changed.quantity == Decimal("3.000")
    if changed.unit_rate is not None:
        assert changed.line_value == (Decimal("3.000") * changed.unit_rate).quantize(
            Decimal("0.01")
        )
    assert load_approval(directory).approved is False
    try:
        approved_training_rows(directory, updated)
        raise AssertionError("training export must stay closed")
    except EstimatorError:
        pass
    undone = record(directory, result, action="undo", reason="تراجع")
    restored = next(item for item in undone.lines if item.line_id == line.line_id)
    assert restored.quantity == line.quantity


def test_certificate_upload_is_refused(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    path = tmp_path / "مستخلص ختامي.pdf"
    _pdf(path)
    try:
        estimate(EstimateRequest.from_paths(tmp_path, drawings=[path], synthetic=True))
        raise AssertionError("certificate must be refused")
    except EstimatorError as exc:
        assert "مستخلص" in str(exc)


def test_formula_like_text_is_neutralized(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    result = estimate(
        EstimateRequest.from_paths(tmp_path, drawings=[_pdf(tmp_path / "plan.pdf")], synthetic=True)
    )
    directory = tmp_path / "estimates" / result.run_id
    updated = record(
        directory,
        result,
        action="add",
        reason="بند للمراجعة",
        new={"description": "=CMD()", "unit": "عدد", "quantity": "1", "unit_rate": "2"},
    )
    from dyar_ai_engine.estimator.workbooks import write_estimate_workbooks

    write_estimate_workbooks(updated, directory)
    book = load_workbook(directory / "DYAR_BOQ.xlsx")
    found = False
    for sheet in book.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if cell.value == "=CMD()":
                    found = True
                    assert cell.quotePrefix
    assert found


def test_ambiguous_comma_and_blank_number() -> None:
    assert parse_optional_number("", field_ar="الكمية") is None
    assert parse_optional_number("١٢.٥", field_ar="الكمية") == Decimal("12.5")
    try:
        parse_optional_number("1,200", field_ar="الكمية")
        raise AssertionError("comma must be refused")
    except EstimatorError:
        pass


def test_area_keeps_thousands_separator(tmp_path: Path) -> None:
    info = tmp_path / "info.txt"
    info.write_text("مساحة داخلية 1,200 م2", encoding="utf-8")
    context = extract_inference(info=info, drawing=None, design=None)
    assert context.indoor_area_m2 == Decimal("1200")


def test_category_incomplete_count_includes_review_lines() -> None:
    from dyar_ai_engine.estimator.calc import recalculate
    from dyar_ai_engine.estimator.types import EstimateLine

    lines = [
        EstimateLine(
            line_id="L001",
            item_code="door|a",
            description="باب",
            category="door",
            unit="pcs",
            quantity=Decimal("2"),
            quantity_method="qty_per_room",
            material_cost=Decimal("10.00"),
            labor_cost=Decimal("5.00"),
            unit_rate=Decimal("20.00"),
            rate_source="historical_reference",
        ),
        EstimateLine(
            line_id="L002",
            item_code="door|b",
            description="باب آخر",
            category="door",
            unit="pcs",
            quantity=None,
            unit_rate=Decimal("20.00"),
            material_cost=None,
            labor_cost=None,
        ),
    ]
    _updated, totals = recalculate(lines)
    door = totals.categories[0]
    assert door.priced_total == Decimal("40.00")
    assert door.unresolved_items == 1
    assert door.incomplete_items == 2
    assert door.split_missing_items == 1
    assert door.complete is False
    assert door.totals_complete is False


def test_optional_inputs_and_multiple_drawings(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    info = tmp_path / "info.txt"
    info.write_text("فيلا مساحة داخلية 80 م2", encoding="utf-8")
    spec = tmp_path / "spec.txt"
    spec.write_text("دهان بلاستيك", encoding="utf-8")
    result = estimate(
        EstimateRequest.from_paths(
            tmp_path,
            infos=[info],
            drawings=[_pdf(tmp_path / "a-2d.pdf"), _pdf(tmp_path / "b-2d.pdf")],
            designs=[_pdf(tmp_path / "design-3d.pdf")],
            specs=[spec],
            synthetic=True,
        )
    )
    roles = {item.role for item in result.documents}
    assert roles >= {"info", "drawing", "design", "spec"}
    assert result.strategy.name == "v1sel_median"
    book = load_workbook(tmp_path / "estimates" / result.run_id / "DYAR_BOQ.xlsx")
    headers = [cell.value for cell in book.active[5]]
    assert "نوع المصدر" in headers
    assert "الدليل" in headers


def test_content_sniff_ignores_extension() -> None:
    assert sniff(b"%PDF-1.4\n") == "pdf"
    assert sniff("نص عربي".encode()) == "txt"
    assert Upload(name="x.pdf", data=b"hello").name == "x.pdf"
