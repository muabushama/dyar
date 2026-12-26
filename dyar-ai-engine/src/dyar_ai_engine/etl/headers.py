"""Worksheet header mapping. Arabic and English column names."""

from __future__ import annotations

from typing import Any

Needles = tuple[str, ...]

DESCRIPTION = ("description", "item", "بيان", "الوصف", "بند")
QTY = ("qty", "quantity", "كميه", "كمية")
UNIT = ("unit", "uom", "وحدة")
RATE = ("rate", "price", "سعر", "فئة")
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


def header_map(sheet: Any) -> dict[str, int]:
    mapping: dict[str, int] = {}
    for cell in sheet[1]:
        if cell.value is None:
            continue
        mapping[str(cell.value).strip().casefold()] = cell.column
    return mapping


def find_column(headers: dict[str, int], needles: Needles) -> int | None:
    for name, column in headers.items():
        if any(token in name for token in needles):
            return column
    return None


def cell_a1(column: int | None, row: int) -> str | None:
    if column is None:
        return None
    return f"{_col_letters(column)}{row}"


def _col_letters(column: int) -> str:
    letters = []
    current = column
    while current:
        current, rem = divmod(current - 1, 26)
        letters.append(chr(65 + rem))
    return "".join(reversed(letters))
