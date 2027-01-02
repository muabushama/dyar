from decimal import Decimal
from pathlib import Path

import pandas as pd
import pytest
from openpyxl import Workbook, load_workbook
from pypdf import PdfWriter

from dyar_ai_engine.etl.safe_calc import SheetCalc
from dyar_ai_engine.mvp.infer import extract_inference
from dyar_ai_engine.mvp.predict import run_predict
from dyar_ai_engine.mvp.retrieve import load_index
from dyar_ai_engine.mvp.select import select_items_v1, select_items_v2, select_items_v3
from dyar_ai_engine.mvp.sensitivity import run_sensitivity
from dyar_ai_engine.mvp.vision_providers import (
    DisabledGeminiProvider,
    DisabledOpenAIProvider,
    inspect_local_hardware,
    load_vision_provider,
)
from dyar_ai_engine.schema.values import Presence
from dyar_ai_engine.vision.errors import RemoteVisionForbiddenError


def _etl(root: Path) -> None:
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
                "catalog_key": "kitchen|nospec|ls|d:kit",
                "family": "kitchen",
                "spec": "",
                "description_normalized": "مطبخ",
                "unit": "ls",
                "match_status": "unmatched",
            },
            {
                "catalog_key": "ceramic_tile|nospec|m2|d:cer",
                "family": "ceramic_tile",
                "spec": "",
                "description_normalized": "سيراميك",
                "unit": "m2",
                "match_status": "unmatched",
            },
            {
                "catalog_key": "ceramic_tile|60x60|m2|d:c60",
                "family": "ceramic_tile",
                "spec": "60x60",
                "description_normalized": "سيراميك 60x60",
                "unit": "m2",
                "match_status": "unmatched",
            },
            {
                "catalog_key": "other|nospec|m2|d:zzz",
                "family": "other",
                "spec": "",
                "description_normalized": "بند نادر غير مرتبط",
                "unit": "m2",
                "match_status": "unmatched",
            },
            {
                "catalog_key": "marble|nospec|m2|d:mrb",
                "family": "marble",
                "spec": "",
                "description_normalized": "رخام",
                "unit": "m2",
                "match_status": "unmatched",
            },
            {
                "catalog_key": "design|nospec|ls|d:3d",
                "family": "other",
                "spec": "",
                "description_normalized": "3d-max shop drawings",
                "unit": "ls",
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
                "catalog_key": "kitchen|nospec|ls|d:kit",
                "quantity.presence": "present",
                "quantity.value": "1",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "kitchen|nospec|ls|d:kit",
                "quantity.presence": "present",
                "quantity.value": "1",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": "ceramic_tile|nospec|m2|d:cer",
                "quantity.presence": "present",
                "quantity.value": "40",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "ceramic_tile|nospec|m2|d:cer",
                "quantity.presence": "present",
                "quantity.value": "42",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": "ceramic_tile|60x60|m2|d:c60",
                "quantity.presence": "present",
                "quantity.value": "30",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "ceramic_tile|60x60|m2|d:c60",
                "quantity.presence": "present",
                "quantity.value": "35",
            },
            {
                "anon_id": "anon-c",
                "catalog_key": "marble|nospec|m2|d:mrb",
                "quantity.presence": "present",
                "quantity.value": "8",
            },
            {
                "anon_id": "anon-c",
                "catalog_key": "other|nospec|m2|d:zzz",
                "quantity.presence": "present",
                "quantity.value": "5",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": "design|nospec|ls|d:3d",
                "quantity.presence": "present",
                "quantity.value": "1",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": "design|nospec|ls|d:3d",
                "quantity.presence": "present",
                "quantity.value": "1",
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


def test_info_text_changes_item_selection(tmp_path: Path) -> None:
    _etl(tmp_path)
    index = load_index(tmp_path, exclude_anon_id="anon-target", holdout_anon_id="anon-hold")
    from dyar_ai_engine.mvp.infer import InferenceContext

    kitchen = InferenceContext(scope_families=["kitchen"], room_types=["kitchen"])
    paint = InferenceContext(scope_families=["paint"], room_types=["living"])
    kit_sel = select_items_v2(index, kitchen)
    paint_sel = select_items_v2(index, paint)
    kit_keys = {row.item.catalog_key for row in kit_sel if row.inclusion == "required"}
    paint_keys = {row.item.catalog_key for row in paint_sel if row.inclusion == "required"}
    sized = next(row for row in paint_sel if row.item.catalog_key.endswith("d:c60"))
    assert sized.inclusion == "optional"
    assert "kitchen|nospec|ls|d:kit" in kit_keys
    assert "paint|nospec|m2|d:aaa" in paint_keys
    assert "ceramic_tile|nospec|m2|d:cer" in kit_keys
    assert "other|nospec|m2|d:zzz" not in kit_keys
    assert "other|nospec|m2|d:zzz" not in paint_keys


def test_extract_inference_reads_info_and_does_not_invent_area(tmp_path: Path) -> None:
    info = tmp_path / "info.txt"
    info.write_text("فيلا تشطيب مطبخ وحمام سيراميك\nمساحه داخلي 150\n", encoding="utf-8")
    drawing = tmp_path / "plan.pdf"
    _blank_pdf(drawing)
    ctx = extract_inference(info=info, drawing=drawing, design=None)
    assert ctx.property_type == "villa"
    assert ctx.indoor_area_m2 == Decimal("150")
    assert "kitchen" in ctx.scope_families or "kitchen" in ctx.room_types
    ctx2 = extract_inference(info=None, drawing=drawing, design=None)
    assert ctx2.indoor_area_m2 is None
    assert "indoor_area_m2" in ctx2.missing


def test_predict_v2_uses_info_and_writes_v2_workbooks(tmp_path: Path) -> None:
    _etl(tmp_path)
    info = tmp_path / "info.txt"
    info.write_text("apartment living paint plaster\nindoor 80\n", encoding="utf-8")
    drawing = tmp_path / "plan.pdf"
    _blank_pdf(drawing)
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        info=info,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        run_id="v2-run",
        pipeline="v2",
    )
    keys = {line.item_code for line in run.result.lines if line.inclusion == "required"}
    assert "other|nospec|m2|d:zzz" not in keys
    assert (tmp_path / "mvp" / "v2-run" / "DYAR_Predicted_BOQ_V2.xlsx").is_file()
    assert (tmp_path / "mvp" / "v2-run" / "DYAR_Predicted_BOQ.xlsx").is_file()
    book = load_workbook(tmp_path / "mvp" / "v2-run" / "DYAR_Predicted_BOQ_V2.xlsx")
    assert book.active["N2"].value == "التصنيف"


def test_count_unit_not_scaled_by_area(tmp_path: Path) -> None:
    _etl(tmp_path)
    info = tmp_path / "info.txt"
    info.write_text("مطبخ indoor 400\nمساحه داخلي 400\n", encoding="utf-8")
    drawing = tmp_path / "plan.pdf"
    _blank_pdf(drawing)
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        info=info,
        design=None,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        run_id="count-run",
    )
    kitchen = next(line for line in run.result.lines if line.category == "kitchen")
    assert kitchen.quantity != Decimal("400")
    assert kitchen.quantity_method != "qty_per_area"


def test_remote_vision_stays_disabled() -> None:
    with pytest.raises(RemoteVisionForbiddenError):
        DisabledGeminiProvider().analyze_image(None, page_index=0)
    with pytest.raises(RemoteVisionForbiddenError):
        DisabledOpenAIProvider().analyze_image(None, page_index=0)
    provider = load_vision_provider()
    assert provider.local_only is True
    hardware = inspect_local_hardware()
    assert "cpu_count" in hardware


def test_sensitivity_changes_predictions(tmp_path: Path) -> None:
    _etl(tmp_path)
    result = run_sensitivity(tmp_path, holdout_anon_id="anon-hold")
    assert result["passed"] is True
    assert result["quantities_changed"] is True
    assert result["vision_changes_optional_candidates"] is True


def test_v3_keeps_design_service_and_does_not_require_all_rare(tmp_path: Path) -> None:
    _etl(tmp_path)
    index = load_index(tmp_path, exclude_anon_id="anon-target", holdout_anon_id="anon-hold")
    from dyar_ai_engine.mvp.infer import InferenceContext

    ctx = InferenceContext(scope_families=["paint"], room_types=["living"])
    v1 = {row.item.catalog_key for row in select_items_v1(index)}
    v3 = select_items_v3(index, ctx)
    required = {row.item.catalog_key for row in v3 if row.inclusion == "required"}
    optional = {row.item.catalog_key for row in v3 if row.inclusion == "optional"}
    assert "design|nospec|ls|d:3d" in v1
    assert "design|nospec|ls|d:3d" in required
    assert "other|nospec|m2|d:zzz" not in required
    assert "paint|nospec|m2|d:aaa" in required
    assert "other|nospec|m2|d:zzz" in optional or "other|nospec|m2|d:zzz" not in {
        row.item.catalog_key for row in v3
    }


def test_predict_v3_writes_v3_workbooks(tmp_path: Path) -> None:
    _etl(tmp_path)
    info = tmp_path / "info.txt"
    info.write_text("apartment living paint plaster\nindoor 80\n", encoding="utf-8")
    drawing = tmp_path / "plan.pdf"
    _blank_pdf(drawing)
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        info=info,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        run_id="v3-run",
        pipeline="v3",
    )
    required = {line.item_code for line in run.result.lines if line.inclusion == "required"}
    assert "design|nospec|ls|d:3d" in required
    assert (tmp_path / "mvp" / "v3-run" / "DYAR_Predicted_BOQ_V3.xlsx").is_file()
    silent = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        info=info,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        run_id="v3-quiet",
        pipeline="v3",
        emit_excel=False,
    )
    assert silent.files == {}


def test_v1_quantity_mode_uses_median_not_knn(tmp_path: Path) -> None:
    _etl(tmp_path)
    info = tmp_path / "info.txt"
    info.write_text("kitchen\n", encoding="utf-8")
    drawing = tmp_path / "plan.pdf"
    _blank_pdf(drawing)
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        info=info,
        design=None,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        run_id="v1-run",
        pipeline="v1",
        emit_excel=False,
    )
    methods = {line.quantity_method for line in run.result.lines}
    assert "knn" not in methods
    assert "historical_retrieval" in methods or "qty_per_area" in methods


def test_vision_families_are_optional_not_required_dump(tmp_path: Path) -> None:
    _etl(tmp_path)
    index = load_index(tmp_path, exclude_anon_id="anon-target", holdout_anon_id="anon-hold")
    from dyar_ai_engine.mvp.infer import InferenceContext

    kitchen = InferenceContext(scope_families=["kitchen"], room_types=["kitchen"])
    vision = InferenceContext(
        scope_families=["kitchen"],
        room_types=["kitchen"],
        design_families=["marble"],
    )
    kit = select_items_v3(index, kitchen)
    vis = select_items_v3(index, vision)
    kit_opt = {row.item.catalog_key for row in kit if row.inclusion == "optional"}
    vis_opt = {row.item.catalog_key for row in vis if row.inclusion == "optional"}
    vis_req = {row.item.catalog_key for row in vis if row.inclusion == "required"}
    assert "marble|nospec|m2|d:mrb" not in vis_req
    assert "marble|nospec|m2|d:mrb" in vis_opt
    assert vis_opt != kit_opt


def test_gemini_pilot_stays_disabled_and_has_budget() -> None:
    from dyar_ai_engine.mvp.vision_gemini import prepare_pilot, remote_authorized

    assert remote_authorized() is False
    plan = prepare_pilot(image_count=18, artifact_root=Path("."))
    assert plan["remote_api_called"] is False
    assert plan["proposed_model"] == "gemini-3.5-flash-lite"
    assert plan["cost"]["within_cap"] is True


def test_iferror_and_average() -> None:
    book = Workbook()
    sheet = book.active
    sheet["A1"] = 10
    sheet["B1"] = 0
    sheet["C1"] = "=IFERROR(A1/B1,3)"
    sheet["D1"] = "=AVERAGE(A1,6)"
    sheet["E1"] = "=ROUNDUP(1.1,0)"
    sheet["F1"] = "=IFNA(A1/B1,4)"
    calc = SheetCalc(sheet)
    assert calc.observed(3, 1).presence is Presence.PRESENT
    assert calc.observed(3, 1).value == Decimal("3")
    assert calc.observed(4, 1).value == Decimal("8")
    assert calc.observed(5, 1).value == Decimal("2")
    assert calc.observed(6, 1).value == Decimal("4")
