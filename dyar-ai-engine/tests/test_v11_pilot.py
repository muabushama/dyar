"""V1.1 practical pilot: vision, measurements, dataset, corrections. Synthetic only."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pandas as pd
from openpyxl import Workbook, load_workbook
from pypdf import PdfWriter

from dyar_ai_engine.canonical.review import DECISIONS
from dyar_ai_engine.estimator.corrections import record
from dyar_ai_engine.estimator.dataset import add_project, approve_labels, training_eligible
from dyar_ai_engine.estimator.exports import write_approved_corrections
from dyar_ai_engine.estimator.intake import Upload
from dyar_ai_engine.estimator.measurements import (
    OpeningMeasurement,
    ProjectMeasurements,
    RoomMeasurement,
    overlay_measurements,
    save_measurements,
)
from dyar_ai_engine.estimator.service import EstimateRequest, estimate, open_run
from dyar_ai_engine.estimator.types import EstimateLine, EstimatorError
from dyar_ai_engine.estimator.vision_job import overlay_visual_evidence
from dyar_ai_engine.mvp.render_pages import RenderDeck, RenderImage
from dyar_ai_engine.mvp.vision_semantic import (
    PROBES,
    SEMANTIC_PROVIDER,
    ObservationCache,
    RenderObservation,
    VisionCancelled,
    VisionEvidence,
    observe_deck,
)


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


def _xlsx(path: Path) -> Path:
    book = Workbook()
    book.active["A1"] = "بند"
    path.parent.mkdir(parents=True, exist_ok=True)
    book.save(path)
    return path


def test_engineer_measurements_replace_supported_quantities_only(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    result = estimate(
        EstimateRequest.from_paths(tmp_path, drawings=[_pdf(tmp_path / "plan.pdf")], synthetic=True)
    )
    paint = next(item for item in result.lines if item.category == "paint")
    door = next(item for item in result.lines if item.category == "door")
    original_paint = paint.quantity
    directory = tmp_path / "estimates" / result.run_id
    save_measurements(
        directory,
        ProjectMeasurements(
            rooms=[
                RoomMeasurement(
                    room_id="R001",
                    label="معيشة",
                    room_type="living",
                    length_m=Decimal("4"),
                    width_m=Decimal("5"),
                    ceiling_height_m=Decimal("3"),
                    openings=[OpeningMeasurement(kind="door", count=2, width_m=Decimal("0.9"))],
                    finishes=["paint"],
                )
            ],
            contractual_scope=["paint", "door"],
            reviewer="engineer",
            reason="قياس موقع",
        ),
    )
    updated = open_run(tmp_path, result.run_id)
    measured_paint = next(item for item in updated.lines if item.line_id == paint.line_id)
    measured_door = next(item for item in updated.lines if item.line_id == door.line_id)
    assert measured_paint.quantity == Decimal("54.000")
    assert measured_paint.quantity_method == "verified_measurement"
    assert "engineer_measurement" in measured_paint.evidence
    assert measured_paint.raw_quantity == original_paint
    assert measured_door.quantity == Decimal("2.000")
    assert measured_door.quantity_method == "verified_measurement"
    book = load_workbook(directory / "DYAR_Forecast_Certificate.xlsx")
    assert "مستخلص متوقع — غير معتمد للصرف" in str(book.active["A1"].value)


def test_visual_evidence_never_invents_quantities(tmp_path: Path) -> None:
    from dyar_ai_engine.estimator.types import Estimate, StrategyRecord
    from dyar_ai_engine.estimator.vision_job import EVIDENCE_FILE

    line = EstimateLine(
        line_id="L001",
        item_code="paint|a",
        description="دهان",
        category="paint",
        unit="m2",
        quantity=Decimal("10"),
        quantity_method="historical_retrieval",
        raw_quantity=Decimal("10"),
    )
    evidence = VisionEvidence(
        provider=SEMANTIC_PROVIDER,
        vocabulary=["paint"],
        views=2,
        present={"paint": [1, 2]},
    )
    (tmp_path / EVIDENCE_FILE).write_text(evidence.model_dump_json(), encoding="utf-8")
    estimate_now = Estimate(
        run_id="est-20260101T000000Z-aaaaaaaaaaaa",
        created_at="2026-01-01T00:00:00+00:00",
        project_name="تجريبي",
        strategy=StrategyRecord(
            name="v1sel_median",
            version="1",
            provider="median",
            pipeline=None,
            config_sha256="a" * 64,
            data_version="v3",
            engine_version="0.9.3",
        ),
        lines=[line],
    )
    target = overlay_visual_evidence(estimate_now, tmp_path)
    assert target.lines[0].quantity == Decimal("10")
    assert target.lines[0].quantity_method == "historical_retrieval"
    assert any(item.startswith("visual_observation:paint") for item in target.lines[0].evidence)


def test_observe_deck_cancel_keeps_cache(tmp_path: Path) -> None:
    cache = ObservationCache(tmp_path)
    deck = RenderDeck(
        page_count=1,
        renders=[
            RenderImage(
                page_index=0,
                image=__import__("numpy").zeros((8, 8, 3), dtype="uint8"),
                digest="b" * 64,
            )
        ],
    )

    def _cancel() -> bool:
        return True

    try:
        observe_deck(deck, cache=cache, client=None, should_cancel=_cancel)
        raise AssertionError("cancel must raise")
    except VisionCancelled:
        pass
    assert cache.get(deck.renders[0]) is None


def test_vision_job_skips_cached_pages(tmp_path: Path) -> None:
    from tests.test_vision_semantic import _deck_pdf

    from dyar_ai_engine.estimator.types import SourceDocument
    from dyar_ai_engine.estimator.vision_job import analyse_designs

    design = _deck_pdf(tmp_path / "design.pdf")
    cache = ObservationCache(tmp_path)
    from dyar_ai_engine.mvp.render_pages import load_render_deck

    deck = load_render_deck(design)
    for render in deck.renders:
        cache.put(
            render,
            RenderObservation(
                page_number=render.page_index + 1,
                image_sha256=render.digest,
                provider=SEMANTIC_PROVIDER,
                scores=dict.fromkeys(PROBES, 0.85),
            ),
        )
    document = SourceDocument(
        role="design",
        display_name="design.pdf",
        stored_name=design.name,
        sha256="c" * 64,
        size=design.stat().st_size,
    )
    staged_dir = tmp_path / "run"
    staged_dir.mkdir()
    inputs = staged_dir / "inputs"
    inputs.mkdir()
    target = inputs / design.name
    target.write_bytes(design.read_bytes())
    from dyar_ai_engine.estimator.intake import StagedFile

    calls = {"n": 0}

    class _Boom:
        def observe(self, render):
            calls["n"] += 1
            raise AssertionError("cached pages must not be inferred again")

    state = analyse_designs(
        artifact_root=tmp_path,
        directory=staged_dir,
        designs=[StagedFile(document=document, path=target, md5="")],
        client=_Boom(),  # type: ignore[arg-type]
    )
    assert state.status == "complete"
    assert state.cached == state.total
    assert calls["n"] == 0
    _ = document


def test_dataset_separates_inputs_from_labels_and_refuses_holdout(tmp_path: Path) -> None:
    (tmp_path / "audit").mkdir()
    (tmp_path / "audit" / "holdout-lock.json").write_text(
        '{"anon_id": "anon-locked"}', encoding="utf-8"
    )
    drawing = Upload.from_path(_pdf(tmp_path / "plan.pdf"))
    boq = Upload.from_path(_xlsx(tmp_path / "boq.xlsx"))
    record = add_project(
        tmp_path,
        project_name="فيلا تجريبية",
        uploads={"drawing": [drawing], "boq": [boq]},
    )
    assert record.labels_approved is False
    assert record.auto_retrain is False
    assert record.completeness["complete_for_archive"] is True
    groups = {item.group for item in record.files}
    assert groups == {"input", "target"}
    try:
        training_eligible(tmp_path)
        approved = training_eligible(tmp_path)
        assert approved == []
    except EstimatorError:
        raise
    approved = approve_labels(tmp_path, record.project_id, reason="مراجعة مالك")
    assert approved.labels_approved is True
    assert [item.project_id for item in training_eligible(tmp_path)] == [record.project_id]
    try:
        add_project(
            tmp_path,
            project_name="فيلا تجريبية",
            uploads={"drawing": [drawing], "boq": [boq]},
        )
        raise AssertionError("duplicate must be refused")
    except EstimatorError:
        pass
    try:
        add_project(
            tmp_path,
            project_name="محجوز",
            requested_id="anon-locked",
            uploads={"drawing": [drawing], "boq": [boq]},
        )
        raise AssertionError("holdout must be refused")
    except EstimatorError as exc:
        assert "محجوز" in str(exc)


def test_approved_corrections_workbook_keeps_original_and_corrected(tmp_path: Path) -> None:
    _tiny_etl(tmp_path)
    result = estimate(
        EstimateRequest.from_paths(tmp_path, drawings=[_pdf(tmp_path / "plan.pdf")], synthetic=True)
    )
    line = next(item for item in result.lines if item.quantity is not None)
    directory = tmp_path / "estimates" / result.run_id
    try:
        write_approved_corrections(result, directory)
        raise AssertionError("unapproved corrections must not export")
    except EstimatorError:
        pass
    record(
        directory,
        result,
        action="correct",
        reason="مراجعة كمية",
        line_id=line.line_id,
        field="quantity",
        new="7",
    )
    record(directory, result, action="approve_training", reason="اعتماد للتدريب")
    updated = open_run(tmp_path, result.run_id)
    path = write_approved_corrections(updated, directory)
    book = load_workbook(path)
    sheet = book["التصحيحات المعتمدة"]
    values = [cell.value for row in sheet.iter_rows() for cell in row]
    assert "مراجعة كمية" in values
    assert any(value == "7.000" or value == "7" or str(value).startswith("7") for value in values)
    assert book["تسميات التدريب"].cell(2, 1).value == result.run_id


def test_canonical_decisions_include_approve_reject_edit() -> None:
    assert DECISIONS["اعتماد"] == "same"
    assert DECISIONS["رفض"] == "different"
    assert DECISIONS["تعديل"] == "unsure"
    assert DECISIONS["غير متأكد"] == "unsure"


def test_measurement_overlay_excludes_out_of_scope_families() -> None:
    from dyar_ai_engine.estimator.types import Estimate, StrategyRecord

    estimate_now = Estimate(
        run_id="est-20260101T000000Z-bbbbbbbbbbbb",
        created_at="2026-01-01T00:00:00+00:00",
        project_name="تجريبي",
        strategy=StrategyRecord(
            name="v1sel_median",
            version="1",
            provider="median",
            pipeline=None,
            config_sha256="a" * 64,
            data_version="v3",
            engine_version="0.9.3",
        ),
        lines=[
            EstimateLine(
                line_id="L001",
                item_code="kitchen|a",
                description="مطبخ",
                category="kitchen",
                unit="ls",
                quantity=Decimal("1"),
            )
        ],
    )
    directory = Path("/tmp/dyar-measure-scope")
    directory.mkdir(parents=True, exist_ok=True)
    save_measurements(
        directory,
        ProjectMeasurements(
            rooms=[
                RoomMeasurement(
                    room_id="R001",
                    label="غرفة",
                    room_type="living",
                    floor_area_m2=Decimal("12"),
                )
            ],
            contractual_scope=["paint"],
        ),
    )
    updated = overlay_measurements(estimate_now, directory)
    assert updated.lines[0].inclusion == "excluded"
    assert updated.lines[0].quantity == Decimal("1")
