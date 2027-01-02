"""SYNTHETIC vector PDF drawings. Not real DYAR projects."""

from __future__ import annotations

from pathlib import Path

from pypdf import PdfWriter
from pypdf.generic import (
    DecodedStreamObject,
    DictionaryObject,
    NameObject,
    NumberObject,
)

MARKER = "SYNTHETIC"


def write_synthetic_drawing_pdf(path: Path) -> Path:
    """Floor plan + ceiling plan of the same SYNTHETIC living room."""
    writer = PdfWriter()
    _add_page(writer, _floor_plan_content())
    _add_page(writer, _ceiling_plan_content())
    writer.add_metadata({"/Title": "SYNTHETIC DYAR drawing fixture — not production data"})
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def write_cad_like_drawing_pdf(path: Path) -> Path:
    """CAD-style sheet: unitless sizes next to a room label. Not a real project."""
    writer = PdfWriter()
    content = "\n".join(
        [
            "q 0 0 0 RG 1 w",
            "100 200 m 270 200 l S",
            "270 200 m 270 305 l S",
            "270 305 m 100 305 l S",
            "100 305 m 100 200 l S",
            "Q",
            "BT /F1 12 Tf 100 520 Td (SYNTHETIC FLOOR PLAN) Tj ET",
            "BT /F1 11 Tf 140 240 Td (KITCHEN) Tj ET",
            "BT /F1 10 Tf 160 175 Td (3.40) Tj ET",
            "BT /F1 10 Tf 40 250 Td (2.10) Tj ET",
        ]
    )
    _add_page(writer, content)
    writer.add_metadata({"/Title": "SYNTHETIC CAD-like drawing with unitless dimensions"})
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def write_conflict_drawing_pdf(path: Path) -> Path:
    writer = PdfWriter()
    _add_page(writer, _conflict_plan_content())
    writer.add_metadata({"/Title": "SYNTHETIC conflicting-scale drawing"})
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def _add_page(writer: PdfWriter, content: str) -> None:
    page = writer.add_blank_page(width=595, height=842)
    stream = DecodedStreamObject()
    stream.set_data(content.encode("latin-1"))
    page[NameObject("/Contents")] = stream
    font = DictionaryObject()
    font[NameObject("/Type")] = NameObject("/Font")
    font[NameObject("/Subtype")] = NameObject("/Type1")
    font[NameObject("/BaseFont")] = NameObject("/Helvetica")
    fonts = DictionaryObject()
    fonts[NameObject("/F1")] = font
    resources = DictionaryObject()
    resources[NameObject("/Font")] = fonts
    page[NameObject("/Resources")] = resources
    _ = NumberObject


def _floor_plan_content() -> str:
    # 50 pt / m. Living 5m x 4m at (100,200)..(350,400). Door 1m south, window 1.2m north.
    return "\n".join(
        [
            "q 0 0 0 RG 1 w",
            "100 200 m 175 200 l S",
            "225 200 m 350 200 l S",
            "350 200 m 350 400 l S",
            "350 400 m 240 400 l S",
            "180 400 m 100 400 l S",
            "100 400 m 100 200 l S",
            "Q",
            "BT /F1 12 Tf 100 520 Td (SYNTHETIC FLOOR PLAN) Tj ET",
            "BT /F1 11 Tf 190 290 Td (Living) Tj ET",
            "BT /F1 10 Tf 180 175 Td (5.00 m) Tj ET",
            "BT /F1 10 Tf 40 290 Td (4.00 m) Tj ET",
            "BT /F1 10 Tf 175 155 Td (DOOR 1.00 m) Tj ET",
            "BT /F1 10 Tf 175 415 Td (WINDOW 1.20 m) Tj ET",
            "BT /F1 10 Tf 100 140 Td (H=3.00 m) Tj ET",
            "BT /F1 10 Tf 200 250 Td (DOWNLIGHT) Tj ET",
            "BT /F1 10 Tf 110 210 Td (SOFA) Tj ET",
        ]
    )


def _ceiling_plan_content() -> str:
    return "\n".join(
        [
            "q 0 0 0 RG 1 w",
            "100 200 m 350 200 l 350 400 l 100 400 l h S",
            "Q",
            "BT /F1 12 Tf 100 520 Td (SYNTHETIC CEILING PLAN) Tj ET",
            "BT /F1 11 Tf 190 290 Td (Living) Tj ET",
            "BT /F1 10 Tf 180 175 Td (5.00 m) Tj ET",
            "BT /F1 10 Tf 40 290 Td (4.00 m) Tj ET",
        ]
    )


def _conflict_plan_content() -> str:
    return "\n".join(
        [
            "q 0 0 0 RG 1 w",
            "100 200 m 350 200 l 350 400 l 100 400 l h S",
            "Q",
            "BT /F1 12 Tf 100 520 Td (SYNTHETIC FLOOR PLAN) Tj ET",
            "BT /F1 11 Tf 190 290 Td (Other) Tj ET",
            "BT /F1 10 Tf 180 175 Td (5.00 m) Tj ET",
            "BT /F1 10 Tf 180 150 Td (6.00 m) Tj ET",
        ]
    )
