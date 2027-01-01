"""Compare recomputed totals with money printed in a second document. Text PDFs only."""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٬٫", "01234567890123456789,.")
_NUMBER = re.compile(r"(?<![\d.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\d.,])\d+(?:\.\d+)?")
_SCHEDULE = re.compile(r"(\d{1,3}(?:,\d{3})+(?:\.\d+)?)\s*ج\.م")
MIN_MATCH = Decimal("1000")


@dataclass(frozen=True)
class Schedule:
    installments: tuple[Decimal, ...]
    stated_total: Decimal


def pdf_text(path: Path) -> tuple[str, int]:
    """Text of every readable page, and how many pages could not be read."""
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    parts: list[str] = []
    unread = 0
    for page in PdfReader(str(path)).pages:
        try:
            parts.append(page.extract_text() or "")
        except PyPdfError:
            unread += 1
    return "\n".join(parts), unread


def printed_numbers(text: str) -> list[Decimal]:
    return [
        Decimal(match.group(0).replace(",", ""))
        for match in _NUMBER.finditer(text.translate(_DIGITS))
    ]


def printed_in(value: Decimal | None, numbers: list[Decimal]) -> bool | None:
    """Exact only. Small values match by chance, so they are not evidence."""
    if value is None or value < MIN_MATCH:
        return None
    return any(number == value for number in numbers)


def payment_schedule(text: str) -> Schedule | None:
    """Planned installments whose printed total equals their sum. Not payments made."""
    amounts = [
        Decimal(match.group(1).replace(",", ""))
        for match in _SCHEDULE.finditer(text.translate(_DIGITS))
    ]
    for index, total in enumerate(amounts):
        rest = amounts[:index] + amounts[index + 1 :]
        if len(rest) >= 2 and sum(rest, Decimal("0")) == total:
            return Schedule(installments=tuple(rest), stated_total=total)
    return None
