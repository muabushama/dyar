"""Written drawing evidence: glued dimensions, units, and missing stays missing."""

from decimal import Decimal
from pathlib import Path

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from dyar_ai_engine.drawing.types import TextSpan
from dyar_ai_engine.drawing.written import (
    cad_dimensions,
    choose_cad_drawing,
    extract_written,
    millimetre_values,
    page_evidence_score,
    page_unit,
    room_kind,
    split_dimensions,
)


def test_glued_metre_dimensions_are_split() -> None:
    assert split_dimensions("0.840.300.56") == [
        Decimal("0.84"),
        Decimal("0.30"),
        Decimal("0.56"),
    ]
    assert split_dimensions("1.15 1.30") == [Decimal("1.15"), Decimal("1.30")]


def test_millimetre_sheet_is_not_read_as_metres() -> None:
    assert page_unit(0, 12) == "mm"
    assert page_unit(20, 2) == "m"
    assert millimetre_values("130 2934 1000") == [
        Decimal("130"),
        Decimal("2934"),
        Decimal("1000"),
    ]


def test_room_labels_keep_repeats_as_separate_rooms() -> None:
    assert room_kind("MASTER BEDROOM") == "bedroom"
    assert room_kind("حمام") == "bathroom"
    assert room_kind("Scale") is None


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
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def test_written_extract_reads_labels_and_does_not_invent_area(tmp_path: Path) -> None:
    pdf = _text_pdf(
        tmp_path / "plan.pdf",
        ["KITCHEN", "3.40", "2.10", "BEDROOM", "4.00", "3.20", "0.840.30"],
    )
    drawing = extract_written(pdf)
    assert drawing.rooms == ["kitchen", "bedroom"]
    assert drawing.room_count == 2
    assert drawing.labelled_areas == 0
    assert Decimal("3.40") in drawing.pages[0].dimensions_m
    assert Decimal("0.84") in drawing.pages[0].dimensions_m


def test_paired_cad_span_emits_two_sizes() -> None:
    spans = [
        TextSpan(text="KITCHEN", x_pt=100, y_pt=200, size_pt=11),
        TextSpan(text="3.40x2.10", x_pt=110, y_pt=180, size_pt=10),
    ]
    dims = cad_dimensions(spans, "m")
    assert {item.value_m for item in dims} == {Decimal("3.40"), Decimal("2.10")}


def test_furniture_page_scores_above_an_empty_title() -> None:
    empty = [TextSpan(text="COVER", x_pt=10, y_pt=10, size_pt=12)]
    furniture = [
        TextSpan(text="FURNITURE PLAN", x_pt=10, y_pt=400, size_pt=12),
        TextSpan(text="KITCHEN", x_pt=100, y_pt=200, size_pt=11),
        TextSpan(text="3.40", x_pt=100, y_pt=160, size_pt=10),
        TextSpan(text="2.10", x_pt=40, y_pt=200, size_pt=10),
    ]
    assert page_evidence_score(furniture, "furniture") > page_evidence_score(empty, "other")


def test_render_deck_is_not_chosen_over_a_dimensioned_sheet(tmp_path: Path) -> None:
    deck = _text_pdf(tmp_path / "deck.pdf", ["RECEPTION", "OCTOBER"])
    plan = _text_pdf(
        tmp_path / "plan.pdf",
        ["KITCHEN", *[f"{n / 100:.2f}" for n in range(120, 160)]],
    )
    chosen = choose_cad_drawing([deck, plan])
    assert chosen == plan
