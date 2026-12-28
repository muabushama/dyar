from decimal import Decimal
from pathlib import Path

import pandas as pd
from openpyxl import load_workbook
from pypdf import PdfWriter

from dyar_ai_engine.cli import main
from dyar_ai_engine.mvp.excel_out import write_prediction_workbooks
from dyar_ai_engine.mvp.predict import run_predict
from dyar_ai_engine.mvp.retrieve import load_historical_index
from dyar_ai_engine.mvp.types import PredictedLine, PredictionResult


def _tiny_etl(root: Path) -> None:
    directory = root / "etl" / "v2"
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
                "catalog_key": "secret|nospec|m2|d:bbb",
                "family": "other",
                "spec": "",
                "description_normalized": "بند خاص بالمشروع المستبعد",
                "unit": "m2",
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
                "anon_id": "anon-target",
                "catalog_key": "secret|nospec|m2|d:bbb",
                "quantity.presence": "present",
                "quantity.value": "99",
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
        ]
    )
    catalog.to_parquet(directory / "boq_catalog.parquet", index=False)
    contracted.to_parquet(directory / "contracted_quantities.parquet", index=False)
    prices.to_parquet(directory / "price_history.parquet", index=False)


def _blank_pdf(path: Path) -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)


def test_predict_does_not_require_certificate(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    drawing = tmp_path / "plan.pdf"
    _blank_pdf(drawing)
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        run_id="test-run",
    )
    assert run.result.training is False
    assert run.result.lines
    keys = {line.item_code for line in run.result.lines}
    assert "secret|nospec|m2|d:bbb" not in keys
    assert (tmp_path / "mvp" / "test-run" / "DYAR_Predicted_BOQ.xlsx").is_file()
    assert (tmp_path / "mvp" / "test-run" / "DYAR_Forecast_Final_Certificate.xlsx").is_file()


def test_retrieval_excludes_left_out_and_holdout(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    items = load_historical_index(
        tmp_path, exclude_anon_id="anon-target", holdout_anon_id="anon-hold"
    )
    keys = {item.catalog_key for item in items}
    assert "secret|nospec|m2|d:bbb" not in keys
    paint = next(item for item in items if item.catalog_key.startswith("paint"))
    assert paint.qty_median == Decimal("15") or paint.qty_median == Decimal("15.0")


def test_generated_workbook_formulas_reopen(tmp_path: Path) -> None:
    result = PredictionResult(
        run_id="wb",
        lines=[
            PredictedLine(
                item_code="paint|x",
                description_ar="دهان",
                category="paint",
                unit="m2",
                quantity=Decimal("2"),
                quantity_method="historical_retrieval",
                unit_rate=Decimal("10"),
                unit_rate_source="historical_reference",
                line_total=Decimal("20.00"),
                total_complete=True,
                review_status="ok",
            )
        ],
        project_total=Decimal("20.00"),
        project_total_complete=True,
        baselines_used=["historical_retrieval"],
    )
    files = write_prediction_workbooks(result, tmp_path / "out")
    book = load_workbook(files["boq"], data_only=False)
    sheet = book.active
    assert sheet["A1"].value
    formula = sheet["K3"].value
    assert isinstance(formula, str) and formula.startswith("=")
    banner = load_workbook(files["certificate"]).active["A1"].value
    assert "غير معتمد للصرف" in str(banner)


def test_cli_train_still_blocked_without_synthetic() -> None:
    assert main(["train"]) == 3
