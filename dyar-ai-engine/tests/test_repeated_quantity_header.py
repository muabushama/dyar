"""A repeated quantity title must be settled by the sheet itself, never by position."""

from decimal import Decimal

import pytest
from openpyxl import Workbook

from dyar_ai_engine.audit.identity import ProjectFile, ProjectRecord
from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.etl.extract import extract_workbooks
from dyar_ai_engine.etl.layout import detect_layout
from dyar_ai_engine.etl.tables import CanonicalBundle
from dyar_ai_engine.schema.values import Presence

QTY = "كميه التعاقد"


def _book(headers, rows, hidden=()):
    book = Workbook()
    sheet = book.active
    for column, title in enumerate(headers, start=1):
        sheet.cell(6, column, title)
    for offset, row in enumerate(rows):
        for column, value in enumerate(row, start=1):
            if isinstance(value, str):
                value = value.replace("{r}", str(7 + offset))
            sheet.cell(7 + offset, column, value)
    for letter in hidden:
        sheet.column_dimensions[letter].hidden = True
    return book


REPEATED = ["م", "بيان الاعمال", "الوحدة", QTY, QTY, QTY, "سابق", "حالي", "اجمالي", "الفئة"]
ROWS = [
    [1, "اعمال تجريبيه اولي", "مقط", 1, 300, 200, 0, 1, "=G{r}+H{r}", 900, "=J{r}*D{r}"],
    [2, "اعمال تجريبيه ثانيه", "م2", 40, 25, 15, 0, 38, "=G{r}+H{r}", 90, "=J{r}*D{r}"],
]


def _extract(book, tmp_path):
    path = tmp_path / "certificate.xlsx"
    book.save(path)
    item = ProjectFile(
        relative_path="p/certificate.xlsx",
        path=path,
        role=FileRole.XLSX_CERTIFICATE,
        mime_type="",
        size=1,
        sha256="x",
    )
    record = ProjectRecord(anon_id="anon-synthetic", relative_path="p", files=[item])
    bundle = CanonicalBundle(holdout_anon_id=None, synthetic=True)
    extract_workbooks([record], bundle, HoldoutGuard([record]))
    return bundle


def test_arithmetic_picks_the_multiplied_column(tmp_path) -> None:
    book = _book(REPEATED, ROWS, hidden=("E", "F"))
    assert detect_layout(book.active).contracted_col() == 4
    bundle = _extract(book, tmp_path)
    assert [row.quantity.value for row in bundle.contracted_quantities] == [
        Decimal("1"),
        Decimal("40"),
    ]
    assert [row.quantity.value for row in bundle.executed_quantities] == [
        Decimal("1"),
        Decimal("38"),
    ]


def test_position_does_not_matter(tmp_path) -> None:
    rows = [[*row[:3], row[4], row[5], row[3], *row[6:10], "=J{r}*F{r}"] for row in ROWS]
    assert detect_layout(_book(REPEATED, rows).active).contracted_col() == 6


def test_single_filled_column_is_used_without_formulas() -> None:
    rows = [[1, "اعمال", "عدد", 1, None, None, 0, 1, 1, 900]]
    assert detect_layout(_book(REPEATED, rows).active).contracted_col() == 4


@pytest.mark.parametrize("formula", [None, "=D{r}*E{r}*J{r}"])
def test_unsettled_header_stays_unknown_and_keeps_the_item(formula, tmp_path) -> None:
    rows = [[*row[:10], formula] for row in ROWS]
    book = _book(REPEATED, rows)
    layout = detect_layout(book.active)
    assert layout.contracted_col() is None
    assert layout.contract_unresolved
    lines = _extract(book, tmp_path).contracted_quantities
    assert len(lines) == 2
    assert {row.quantity.presence for row in lines} == {Presence.UNKNOWN}


def test_single_header_with_separate_cost_columns_is_untouched() -> None:
    """Visible material and labour columns drive this total; the lone quantity stays as titled."""
    headers = ["م", "بيان الاعمال", "الوحدة", QTY, "تكلفه خامه", "تكلفه مصنعيه و عماله"]
    headers += ["الفئة", "total dry cost", "خامه", "تكلفه الخامات", "مصنعيات"]
    rows = [[1, "اعمال", "م2", 40, 5, "=E{r}*D{r}", 9, "=G{r}*D{r}", 3, "=D{r}*I{r}", 2]]
    layout = detect_layout(_book(headers, rows, hidden=("E", "F", "G", "H")).active)
    assert layout.contracted_col() == 4
    assert layout.col("material_cost") == 5
    assert layout.col("labor_cost") == 6


def test_reference_in_another_row_or_range_is_not_evidence() -> None:
    rows = [[1, "اعمال", "عدد", 1, 5, 7, 0, 1, 1, 900, "=SUM(F7:F9)*2"]]
    assert detect_layout(_book(REPEATED, rows).active).contracted_col() is None


def test_legacy_policy_reproduces_the_old_choice(monkeypatch) -> None:
    monkeypatch.setenv("DYAR_ETL_REPEATED_HEADERS", "last")
    assert detect_layout(_book(REPEATED, ROWS).active).contracted_col() == 6


EXECUTED = ["م", "بيان الاعمال", "الوحدة", QTY, "حالي", "حالي", "اجمالي الكميه", "الفئة"]


def test_unsettled_executed_header_is_unknown_not_the_cumulative_column(tmp_path) -> None:
    rows = [[1, "اعمال تجريبيه", "م2", 40, 7, 9, 30, 90]]
    book = _book(EXECUTED, rows)
    layout = detect_layout(book.active)
    assert layout.executed_unresolved
    assert layout.executed_col() is None
    bundle = _extract(book, tmp_path)
    assert [row.quantity.presence for row in bundle.executed_quantities] == [Presence.UNKNOWN]
    assert [row.quantity.value for row in bundle.contracted_quantities] == [Decimal("40")]


def test_repeated_executed_header_is_settled_by_arithmetic(tmp_path) -> None:
    rows = [[1, "اعمال تجريبيه", "م2", 40, 7, 9, 30, 90, "=H{r}*E{r}"]]
    layout = detect_layout(_book(EXECUTED, rows).active)
    assert layout.executed_col() == 5
    assert not layout.executed_unresolved


def test_unsettled_contract_header_leaves_the_executed_quantity_alone() -> None:
    layout = detect_layout(_book(REPEATED, [[*row[:10], None] for row in ROWS]).active)
    assert layout.contract_unresolved
    assert not layout.executed_unresolved
    assert layout.executed_col() == 8


def test_unsettled_bare_quantity_title_is_unknown_for_both(tmp_path) -> None:
    headers = ["م", "بيان الاعمال", "الوحدة", "الكميه", "الكميه", "الفئة"]
    layout = detect_layout(_book(headers, [[1, "اعمال", "م2", 4, 5, 90]]).active)
    assert layout.unresolved == {"qty"}
    assert layout.executed_unresolved
    assert layout.contracted(None, None, 7).presence is Presence.UNKNOWN
