"""Engineering quantities replace the median only when a validated rule can compute them."""

from decimal import Decimal
from pathlib import Path

import pandas as pd
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from dyar_ai_engine.drawing.synthetic import write_cad_like_drawing_pdf, write_synthetic_drawing_pdf
from dyar_ai_engine.mvp.infer import extract_inference
from dyar_ai_engine.mvp.predict import run_predict


def _tables(root: Path) -> None:
    directory = root / "etl" / "v2"
    directory.mkdir(parents=True)
    rows = [
        ("paint|nospec|m2|d:aaa", "paint", "دهان حوائط", "m2"),
        ("ceramic_tile|nospec|m2|d:bbb", "ceramic_tile", "سيراميك ارضيات", "m2"),
        ("door|nospec|pcs|d:ccc", "door", "باب خشب", "pcs"),
    ]
    pd.DataFrame(
        [
            {
                "catalog_key": key,
                "family": family,
                "spec": "",
                "description_normalized": desc,
                "unit": unit,
                "match_status": "unmatched",
            }
            for key, family, desc, unit in rows
        ]
    ).to_parquet(directory / "boq_catalog.parquet", index=False)
    contracted = []
    prices = []
    for key, _family, _desc, _unit in rows:
        for anon, qty, rate in (("anon-a", "10", "50"), ("anon-b", "30", "70")):
            contracted.append(
                {
                    "anon_id": anon,
                    "catalog_key": key,
                    "quantity.presence": "present",
                    "quantity.value": qty,
                    "source.document_id": f"doc-{anon}",
                    "source.worksheet": "boq",
                }
            )
            prices.append(
                {
                    "anon_id": anon,
                    "catalog_key": key,
                    "amount.presence": "present",
                    "amount.value": rate,
                }
            )
    pd.DataFrame(contracted).to_parquet(directory / "contracted_quantities.parquet", index=False)
    pd.DataFrame(prices).to_parquet(directory / "price_history.parquet", index=False)


def _blank_pdf(path: Path) -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    with path.open("wb") as handle:
        writer.write(handle)


def _text_pdf(path: Path, lines: list[str]) -> Path:
    writer = PdfWriter()
    page = writer.add_blank_page(width=400, height=400)
    commands = ["BT /F1 12 Tf 40 360 Td"]
    for index, line in enumerate(lines):
        safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if index:
            commands.append("0 -16 Td")
        commands.append(f"({safe}) Tj")
    commands.append("ET")
    stream = DecodedStreamObject()
    stream.set_data("\n".join(commands).encode("latin-1", "replace"))
    page[NameObject("/Contents")] = stream
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
    )
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def test_written_length_width_at_labels_is_measured(tmp_path: Path) -> None:
    pdf = _text_pdf(tmp_path / "plan.pdf", ["KITCHEN", "3.40", "2.10", "BEDROOM", "4.00", "3.20"])
    ctx = extract_inference(info=None, drawing=pdf, design=None)
    assert ctx.drawing.dimension_count >= 4
    assert ctx.drawing.floor_area_m2 == Decimal("19.94")
    assert ctx.indoor_area_m2 is None


def test_unlabelled_written_numbers_are_not_a_floor_area(tmp_path: Path) -> None:
    pdf = _text_pdf(tmp_path / "plan.pdf", ["3.40", "2.10", "4.00", "3.20"])
    ctx = extract_inference(info=None, drawing=pdf, design=None)
    assert ctx.drawing.dimension_count >= 4
    assert ctx.drawing.floor_area_m2 is None
    assert ctx.indoor_area_m2 is None


def test_median_stays_on_default_when_drawing_quantity_is_missing(tmp_path: Path) -> None:
    _tables(tmp_path)
    drawing = tmp_path / "blank.pdf"
    _blank_pdf(drawing)
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        pipeline="v1sel_median",
        emit_excel=False,
    )
    paint = next(item for item in run.result.lines if item.item_code.startswith("paint"))
    assert paint.quantity == Decimal("20")
    assert paint.quantity_method == "historical_retrieval"


def test_validated_drawing_rule_replaces_median_on_engineering_pipeline(tmp_path: Path) -> None:
    _tables(tmp_path)
    drawing = write_synthetic_drawing_pdf(tmp_path / "plan.pdf")
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        pipeline="v1sel_median_eng",
        emit_excel=False,
    )
    paint = next(item for item in run.result.lines if item.item_code.startswith("paint"))
    tile = next(item for item in run.result.lines if item.item_code.startswith("ceramic"))
    door = next(item for item in run.result.lines if item.item_code.startswith("door"))
    assert paint.quantity == Decimal("54.00")
    assert paint.quantity_method == "engineering_calculation"
    assert tile.quantity == Decimal("20.00")
    assert door.quantity == Decimal("1")


def test_default_median_does_not_adopt_drawing_quantities(tmp_path: Path) -> None:
    _tables(tmp_path)
    drawing = write_synthetic_drawing_pdf(tmp_path / "plan.pdf")
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        pipeline="v1sel_median",
        emit_excel=False,
    )
    paint = next(item for item in run.result.lines if item.item_code.startswith("paint"))
    assert paint.quantity == Decimal("20")
    assert paint.quantity_method == "historical_retrieval"


def test_cad_unitless_sizes_at_a_room_label_become_a_floor_area(tmp_path: Path) -> None:
    pdf = write_cad_like_drawing_pdf(tmp_path / "cad.pdf")
    ctx = extract_inference(info=None, drawing=pdf, design=None)
    assert ctx.drawing.floor_area_m2 == Decimal("7.14")
    assert ctx.drawing.wall_area_m2 is None


def test_furniture_sheet_with_written_sizes_is_a_floor_area(tmp_path: Path) -> None:
    pdf = _text_pdf(
        tmp_path / "furniture.pdf",
        ["FURNITURE PLAN", "KITCHEN", "3.40", "2.10", "BEDROOM", "4.00", "3.20"],
    )
    ctx = extract_inference(info=None, drawing=pdf, design=None)
    assert ctx.drawing.floor_area_m2 == Decimal("19.94")


def _two_page_pdf(path: Path, first: list[str], second: list[str]) -> Path:
    writer = PdfWriter()
    for lines in (first, second):
        page = writer.add_blank_page(width=400, height=400)
        commands = ["BT /F1 12 Tf 40 360 Td"]
        for index, line in enumerate(lines):
            safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            if index:
                commands.append("0 -16 Td")
            commands.append(f"({safe}) Tj")
        commands.append("ET")
        stream = DecodedStreamObject()
        stream.set_data("\n".join(commands).encode("latin-1", "replace"))
        page[NameObject("/Contents")] = stream
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def test_square_room_two_equal_sizes_are_a_floor_area(tmp_path: Path) -> None:
    pdf = _text_pdf(tmp_path / "square.pdf", ["BATHROOM", "2.00", "2.00"])
    ctx = extract_inference(info=None, drawing=pdf, design=None)
    assert ctx.drawing.floor_area_m2 == Decimal("4.00")


def test_unlabelled_vector_cells_do_not_block_written_rooms() -> None:
    from dyar_ai_engine.drawing.reconstruct import reconstruct_rooms
    from dyar_ai_engine.drawing.types import (
        DimensionAnnotation,
        ScaleResult,
        TextSpan,
        VectorSegment,
    )

    segments = [
        VectorSegment(x1_pt=40, y1_pt=40, x2_pt=160, y2_pt=40),
        VectorSegment(x1_pt=160, y1_pt=40, x2_pt=160, y2_pt=160),
        VectorSegment(x1_pt=160, y1_pt=160, x2_pt=40, y2_pt=160),
        VectorSegment(x1_pt=40, y1_pt=160, x2_pt=40, y2_pt=40),
    ]
    spans = [
        TextSpan(text="KITCHEN", x_pt=300, y_pt=300, size_pt=11),
        TextSpan(text="3.40", x_pt=300, y_pt=280, size_pt=10),
        TextSpan(text="2.10", x_pt=280, y_pt=300, size_pt=10),
    ]
    rooms = reconstruct_rooms(
        page_index=0,
        page_class="floor_plan",
        segments=segments,
        spans=spans,
        scale=ScaleResult(meters_per_point=Decimal("0.01"), source="written", complete=True),
        height_m=None,
        opening_labels=[],
        cad_dimensions=[
            DimensionAnnotation(text="3.40", value_m=Decimal("3.40"), x_pt=300, y_pt=280),
            DimensionAnnotation(text="2.10", value_m=Decimal("2.10"), x_pt=280, y_pt=300),
        ],
    )
    assert rooms
    assert rooms[0].name == "kitchen"
    assert any("written_length_width" in " ".join(room.source_evidence) for room in rooms)


def test_incomplete_later_page_does_not_void_a_complete_sheet(tmp_path: Path) -> None:
    pdf = _two_page_pdf(
        tmp_path / "mixed.pdf",
        ["FLOOR PLAN", "KITCHEN", "3.40", "2.10", "BEDROOM", "4.00", "3.20"],
        ["FLOOR PLAN", "KITCHEN", "3.40"],
    )
    ctx = extract_inference(info=None, drawing=pdf, design=None)
    assert ctx.drawing.floor_area_m2 == Decimal("19.94")
