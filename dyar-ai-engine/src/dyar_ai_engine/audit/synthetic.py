"""Synthetic historical corpus for Phase 0C. Labelled SYNTHETIC. No real projects."""

from __future__ import annotations

import shutil
from pathlib import Path

from openpyxl import Workbook
from pypdf import PdfWriter

DATASET_ID = "synthetic-audit-v1"
MARKER = "SYNTHETIC"


def write_synthetic_audit_corpus(tree_root: Path) -> Path:
    if tree_root.exists():
        shutil.rmtree(tree_root)
    tree_root.mkdir(parents=True, exist_ok=True)
    _write_complete(
        tree_root / "SYNTH-Alpha",
        title="Alpha",
        mismatch=False,
        missing_date=False,
        mixed_units=False,
        post_construction=False,
        payments=False,
        merged=False,
    )
    _write_complete(
        tree_root / "SYNTH-Beta",
        title="Beta",
        mismatch=True,
        missing_date=True,
        mixed_units=True,
        post_construction=False,
        payments=False,
        merged=True,
    )
    shutil.copytree(tree_root / "SYNTH-Alpha", tree_root / "SYNTH-Gamma")
    _write_incomplete(tree_root / "SYNTH-Delta")
    _write_complete(
        tree_root / "SYNTH-Epsilon",
        title="Epsilon",
        mismatch=False,
        missing_date=False,
        mixed_units=False,
        post_construction=True,
        payments=True,
        merged=False,
    )
    return tree_root


def _write_incomplete(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "info.txt").write_text(f"{MARKER} incomplete project info\n", encoding="utf-8")
    _write_pdf(folder / "plan-2d.pdf", f"{MARKER} 2D only")


def _write_complete(
    folder: Path,
    *,
    title: str,
    mismatch: bool,
    missing_date: bool,
    mixed_units: bool,
    post_construction: bool,
    payments: bool,
    merged: bool,
) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "info.txt").write_text(
        f"{MARKER} project info for {title}\nclassification: finishing\n",
        encoding="utf-8",
    )
    plan_name = "as-built-2d.pdf" if post_construction else "plan-2d.pdf"
    _write_pdf(folder / plan_name, f"{MARKER} 2D {title}")
    _write_pdf(folder / "model-3d.pdf", f"{MARKER} 3D {title}")
    _write_certificate(
        folder / "final-certificate.xlsx",
        mismatch=mismatch,
        missing_date=missing_date,
        mixed_units=mixed_units,
        payments=payments,
        merged=merged,
    )
    _write_boq(folder / "original-boq.xlsx")


def _write_pdf(path: Path, title: str) -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    writer.add_metadata({"/Title": title, "/Subject": MARKER})
    with path.open("wb") as handle:
        writer.write(handle)


def _write_certificate(
    path: Path,
    *,
    mismatch: bool,
    missing_date: bool,
    mixed_units: bool,
    payments: bool,
    merged: bool,
) -> None:
    book = Workbook()
    sheet = book.active
    assert sheet is not None
    sheet.title = "Certificate"
    headers = ["Description", "Qty", "Unit", "Rate", "Discount", "Total"]
    if not missing_date:
        headers.append("Price Date")
    if payments:
        headers.append("Paid")
    for col, header in enumerate(headers, start=1):
        sheet.cell(1, col, header)
    data_row = 2
    if merged:
        sheet.merge_cells(start_row=10, start_column=1, end_row=10, end_column=3)
        sheet.cell(10, 1, "SYNTHETIC CERTIFICATE")
    sheet.cell(data_row, 1, f"{MARKER} ceramic tile")
    sheet.cell(data_row, 2, 10)
    sheet.cell(data_row, 3, "m2")
    sheet.cell(data_row, 4, 100)
    sheet.cell(data_row, 5, 0)
    sheet.cell(data_row, 6, 999 if mismatch else 1000)
    if not missing_date:
        sheet.cell(data_row, 7, "2024-01-15")
    if payments:
        paid_col = 8 if not missing_date else 7
        sheet.cell(data_row, paid_col, 250)
    formula_row = data_row + 1
    sheet.cell(formula_row, 1, f"{MARKER} formula line")
    sheet.cell(formula_row, 2, 2)
    sheet.cell(formula_row, 3, "lm" if mixed_units else "m2")
    sheet.cell(formula_row, 4, 50)
    sheet.cell(formula_row, 5, 0)
    sheet.cell(formula_row, 6, f"=B{formula_row}*D{formula_row}-E{formula_row}")
    book.save(path)


def _write_boq(path: Path) -> None:
    book = Workbook()
    sheet = book.active
    assert sheet is not None
    sheet.title = "BOQ"
    sheet["A1"] = "Description"
    sheet["B1"] = "Qty"
    sheet["C1"] = "Unit"
    sheet["A2"] = f"{MARKER} wall paint"
    sheet["B2"] = 20
    sheet["C2"] = "m2"
    book.save(path)
