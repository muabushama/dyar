from decimal import Decimal

from openpyxl import Workbook

from dyar_ai_engine.etl.safe_calc import SheetCalc
from dyar_ai_engine.schema.values import Presence


def test_multiplies_formula_cells_with_decimal() -> None:
    book = Workbook()
    sheet = book.active
    sheet["D8"] = 2.5
    sheet["E8"] = 40
    sheet["F8"] = "=D8*E8"
    result = SheetCalc(sheet).value(6, 8)
    assert result.provenance == "independent_calc"
    assert result.observed.presence is Presence.PRESENT
    assert result.observed.value == Decimal("100.0") or result.observed.value == Decimal("100")


def test_sum_and_round() -> None:
    book = Workbook()
    sheet = book.active
    sheet["A1"] = 1
    sheet["A2"] = 2
    sheet["A3"] = 3
    sheet["B1"] = "=SUM(A1:A3)"
    sheet["B2"] = "=ROUND(A2/A1,0)"
    calc = SheetCalc(sheet)
    assert calc.observed(2, 1).value == Decimal("6")
    assert calc.observed(2, 2).value == Decimal("2")


def test_if_and_percent() -> None:
    book = Workbook()
    sheet = book.active
    sheet["A1"] = 10
    sheet["B1"] = "=IF(A1>0,A1*10%,0)"
    result = SheetCalc(sheet).observed(2, 1)
    assert result.presence is Presence.PRESENT
    assert result.value == Decimal("1.0") or result.value == Decimal("1")


def test_external_link_is_unsupported() -> None:
    book = Workbook()
    sheet = book.active
    sheet["A1"] = "=[Other.xlsx]Sheet1!A1"
    result = SheetCalc(sheet).value(1, 1)
    assert result.provenance in {"unsupported", "cached_unverified"}
    assert result.observed.presence is Presence.UNKNOWN


def test_circular_reference_unknown() -> None:
    book = Workbook()
    sheet = book.active
    sheet["A1"] = "=A2"
    sheet["A2"] = "=A1"
    result = SheetCalc(sheet).value(1, 1)
    assert result.observed.presence is Presence.UNKNOWN


def test_sum_refuses_unresolved_formula_but_skips_text() -> None:
    book = Workbook()
    sheet = book.active
    sheet["A1"] = 5
    sheet["A2"] = "note"
    sheet["A3"] = "=[Other.xlsx]S!A1"
    sheet["B1"] = "=SUM(A1:A2)"
    sheet["B2"] = "=SUM(A1:A3)"
    calc = SheetCalc(sheet)
    assert calc.observed(2, 1).value == Decimal("5")
    assert calc.observed(2, 2).presence is Presence.UNKNOWN
