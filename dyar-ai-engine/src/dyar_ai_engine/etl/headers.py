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
    max_scan = min(int(sheet.max_row or 1), 20)
    best_row = 1
    best_hits = -1
    needles = DESCRIPTION + QTY + UNIT + RATE + TOTAL
    for row_idx in range(1, max_scan + 1):
        hits = 0
        for cell in sheet[row_idx]:
            if cell.value is None:
                continue
            text = str(cell.value).strip().casefold()
            if any(token in text for token in needles):
                hits += 1
        if hits > best_hits:
            best_hits = hits
            best_row = row_idx
    for cell in sheet[best_row]:
        if cell.value is None:
            continue
        mapping[str(cell.value).strip().casefold()] = cell.column
    mapping["__header_row__"] = best_row
    return mapping


def header_row(headers: dict[str, int]) -> int:
    return int(headers.get("__header_row__", 1))


def find_column(headers: dict[str, int], needles: Needles) -> int | None:
    for name, column in headers.items():
        if name.startswith("__"):
            continue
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
