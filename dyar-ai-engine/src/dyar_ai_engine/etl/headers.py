"""Worksheet header mapping. Arabic and English column names."""

from __future__ import annotations

import os
import re
from typing import Any

from dyar_ai_engine.etl.textnorm import normalize_header

Needles = tuple[str, ...]

DESCRIPTION = ("description", "item", "بيان الاعمال", "بيان", "الوصف", "وصف البند")
QTY = ("qty", "quantity", "كميه", "كمية")
UNIT = ("unit", "uom", "وحدة", "الوحدة")
RATE = ("rate", "price", "سعر", "فئة", "الفئة")
DISCOUNT = ("discount", "خصم")
TOTAL = ("total", "amount", "الإجمالي", "اجمالي", "المجموع")
DATE = ("price date", "date", "تاريخ")
PAID = ("paid", "payment", "دفع", "صرف")
ROOM = ("room", "غرفة", "فراغ")
VARIATION = ("variation", "تغيير", "أوامر تغيير")
LENGTH = ("length", "طول")
WIDTH = ("width", "عرض")
HEIGHT = ("height", "ارتفاع")
KIND = ("kind", "type", "نوع")
FINISH = ("finish", "تشطيب")
NAME = ("name", "اسم", "room")
CONTRACT_QTY = ("كميه التعاقد", "كمية التعاقد", "contracted")
EXECUTED_QTY = ("كميه فعليه", "كمية منفذة", "executed")
MATERIAL = ("تكلفه خامه", "تكلفة الخامات", "material")
LABOR = ("تكلفه مصنعيه", "مصنعيات", "labor")
# DYAR_ETL_REPEATED_HEADERS=last regenerates the pre-fix etl/v2 tables exactly.
REPEATED_POLICY_ENV = "DYAR_ETL_REPEATED_HEADERS"
LEGACY_HEADERS = "last"
SETTLED_HEADERS = "settled"
UNRESOLVED_PREFIX = "__unresolved__"
# Certificates title the executed quantity by period alone, without the word quantity.
PERIOD_QTY = ("الحالي", "حالي", "الحالى")


def repeated_header_policy() -> str:
    legacy = os.environ.get(REPEATED_POLICY_ENV, "") == LEGACY_HEADERS
    return LEGACY_HEADERS if legacy else SETTLED_HEADERS


def header_map(sheet: Any) -> dict[str, int]:
    mapping: dict[str, int] = {}
    max_scan = min(int(sheet.max_row or 1), 20)
    best_row = 1
    best_hits = -1
    needles = DESCRIPTION + QTY + UNIT + RATE + TOTAL + CONTRACT_QTY + MATERIAL + LABOR
    for row_idx in range(1, max_scan + 1):
        hits = 0
        for cell in _row_values(sheet, row_idx):
            if cell is None:
                continue
            text = normalize_header(str(cell))
            if any(normalize_header(token) in text for token in needles):
                hits += 1
        if hits > best_hits:
            best_hits = hits
            best_row = row_idx
    for index, value in enumerate(_row_values(sheet, best_row), start=1):
        if value is None:
            continue
        mapping[normalize_header(str(value))] = index
    if repeated_header_policy() == SETTLED_HEADERS:
        _settle_repeated_quantities(sheet, best_row, mapping)
    mapping["__header_row__"] = best_row
    return mapping


def _settle_repeated_quantities(sheet: Any, header_idx: int, mapping: dict[str, int]) -> None:
    """One quantity title over several columns says nothing about which one is the quantity."""
    columns: dict[str, list[int]] = {}
    for index, value in enumerate(_row_values(sheet, header_idx), start=1):
        if value is not None:
            columns.setdefault(normalize_header(str(value)), []).append(index)
    titles = (*QTY, *CONTRACT_QTY, *EXECUTED_QTY, *PERIOD_QTY)
    needles = [normalize_header(token) for token in titles]
    for name, repeated in columns.items():
        if len(repeated) < 2 or not any(needle in name for needle in needles):
            continue
        settled = _quantity_column(sheet, header_idx, repeated)
        if settled is None:
            mapping[f"{UNRESOLVED_PREFIX}{name}"] = mapping.pop(name)
        else:
            mapping[name] = settled


def _quantity_column(sheet: Any, header_idx: int, repeated: list[int]) -> int | None:
    """The one column the sheet multiplies on its own row, else the only one holding values."""
    multiplied: set[int] = set()
    filled: set[int] = set()
    letters = {column: _col_letters(column) for column in repeated}
    for row in range(header_idx + 1, int(sheet.max_row or 0) + 1):
        filled.update(c for c in repeated if sheet.cell(row, c).value not in (None, ""))
        for column in range(1, int(sheet.max_column or 1) + 1):
            formula = sheet.cell(row, column).value
            if column in letters or not isinstance(formula, str) or not formula.startswith("="):
                continue
            body = formula.upper().replace("$", "").replace(" ", "")
            for candidate, name in letters.items():
                ref = rf"(?<![A-Z!:]){name}{row}(?![0-9:])"
                if re.search(rf"{ref}\*|\*{ref}", body):
                    multiplied.add(candidate)
    evidence = multiplied or filled
    return evidence.pop() if len(evidence) == 1 else None


def header_row(headers: dict[str, int]) -> int:
    return int(headers.get("__header_row__", 1))


def find_column(headers: dict[str, int], needles: Needles) -> int | None:
    best: tuple[int, int] | None = None
    for name, column in headers.items():
        if name.startswith("__"):
            continue
        folded = normalize_header(name)
        for token in needles:
            needle = normalize_header(token)
            if not needle:
                continue
            if needle in {"بند"} and folded not in {"بند", "البند", "رقم البند"}:
                continue
            if needle in {"item"} and folded not in {"item", "items", "item description"}:
                continue
            if needle in folded:
                score = len(needle)
                if best is None or score > best[0]:
                    best = (score, column)
    return None if best is None else best[1]


def cell_a1(column: int | None, row: int) -> str | None:
    if column is None:
        return None
    return f"{_col_letters(column)}{row}"


def _row_values(sheet: Any, row_idx: int) -> list[object | None]:
    values: list[object | None] = []
    merged = _merged_lookup(sheet)
    max_col = int(sheet.max_column or 1)
    for column in range(1, max_col + 1):
        cell = sheet.cell(row_idx, column)
        value = cell.value
        if value is None:
            value = merged.get((row_idx, column))
        values.append(value)
    return values


def _merged_lookup(sheet: Any) -> dict[tuple[int, int], object]:
    lookup: dict[tuple[int, int], object] = {}
    ranges = getattr(getattr(sheet, "merged_cells", None), "ranges", ())
    for merged in ranges:
        min_row = merged.min_row
        min_col = merged.min_col
        max_row = merged.max_row
        max_col = merged.max_col
        origin = sheet.cell(min_row, min_col).value
        if origin is None:
            continue
        for row in range(min_row, max_row + 1):
            for column in range(min_col, max_col + 1):
                lookup[(row, column)] = origin
    return lookup


def _col_letters(column: int) -> str:
    letters = []
    current = column
    while current:
        current, rem = divmod(current - 1, 26)
        letters.append(chr(65 + rem))
    return "".join(reversed(letters))
