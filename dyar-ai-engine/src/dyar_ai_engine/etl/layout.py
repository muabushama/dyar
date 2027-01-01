"""Semantic worksheet layout. Matches roles, not a fixed header row."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

from dyar_ai_engine.etl.headers import UNRESOLVED_PREFIX, cell_a1, header_map, header_row
from dyar_ai_engine.etl.textnorm import normalize_header
from dyar_ai_engine.schema.values import ObservedDecimal, Presence

RowKind = Literal["item", "section", "subtotal", "grand_total", "skip"]

_ROLE_PATTERNS: tuple[tuple[str, tuple[str, ...], int], ...] = (
    (
        "contract_qty",
        ("كميه التعاقد", "كمية التعاقد", "كميه تعاقد", "contracted", "contract qty"),
        20,
    ),
    ("executed_qty", ("كميه فعليه", "كمية منفذة", "كميه منفذه", "executed"), 20),
    ("previous_qty", ("السابق", "سابق"), 16),
    ("current_qty", ("الحالي", "حالي", "الحالى"), 16),
    ("cumulative_qty", ("اجمالي الكميه", "اجمالي الكمية"), 14),
    (
        "material_cost",
        ("تكلفه خامه", "تكلفة الخامات", "تكلفه الخامات", "خامه", "material"),
        18,
    ),
    (
        "labor_cost",
        ("تكلفه مصنعيه", "تكلفه المصنعيات", "مصنعيات", "مصنعيه و عماله", "عماله", "labor"),
        18,
    ),
    (
        "line_total",
        ("الاجمالي التكاليف للبند", "اجمالي التكاليف للبند", "قيمه الاعمال", "قيمة الأعمال"),
        18,
    ),
    ("unit_cost", ("اجمالي تكلفه للوحده", "total dry cost"), 14),
    ("description", ("بيان الاعمال", "بيان الأعمال", "وصف البند", "description"), 16),
    ("unit", ("الوحدة", "وحده", "unit", "uom"), 12),
    ("rate", ("الفئة", "سعر الوحده", "سعر الوحدة", "فئة", "rate", "price"), 12),
    ("discount", ("خصم", "الخصومات", "discount"), 12),
    ("paid", ("دفع", "صرف", "الدفعات", "paid", "payment"), 10),
    ("date", ("تاريخ", "price date", "date"), 8),
    ("room", ("غرفه", "غرفة", "فراغ", "room"), 8),
    ("variation", ("أوامر تغيير", "اوامر تغيير", "variation"), 8),
    ("qty", ("كميه", "كمية", "qty", "quantity"), 6),
    ("total", ("الاجمالي", "اجمالي", "المجموع", "total", "amount"), 4),
)

_CONTRACT_PATTERNS = next(row[1] for row in _ROLE_PATTERNS if row[0] == "contract_qty")
_SUBTOTAL = ("اجمالي", "الاجمالي", "مجموع", "subtotal", "total")
_GRAND = ("الاجمالي النهائي", "الصافي", "المستحق", "grand total", "net")
_SECTION = ("اعمال", "أعمال", "بند رقم")


@dataclass
class SheetLayout:
    header_idx: int
    columns: dict[str, int] = field(default_factory=dict)
    header_names: dict[int, str] = field(default_factory=dict)
    contract_unresolved: bool = False

    def col(self, role: str) -> int | None:
        return self.columns.get(role)

    def description_col(self) -> int | None:
        return self.col("description")

    def unit_col(self) -> int | None:
        return self.col("unit")

    def contracted_col(self) -> int | None:
        return self.col("contract_qty")

    def contracted(self, calc: Any, column: int | None, row: int) -> ObservedDecimal:
        if self.contract_unresolved:
            return ObservedDecimal(presence=Presence.UNKNOWN, original="repeated-quantity-header")
        return calc.observed(column, row)

    def executed_col(self) -> int | None:
        contracted = self.contracted_col()
        for role in ("current_qty", "executed_qty", "cumulative_qty", "qty"):
            column = self.col(role)
            if column and column != contracted:
                return column
        return None

    def rate_col(self) -> int | None:
        return self.col("rate") or self.col("unit_cost")

    def line_total_col(self) -> int | None:
        return self.col("line_total") or self.col("total")


def detect_layout(sheet: Any) -> SheetLayout:
    headers = header_map(sheet)
    layout = SheetLayout(header_idx=header_row(headers))
    scored: dict[str, tuple[int, int]] = {}
    for name, column in headers.items():
        if name.startswith(UNRESOLVED_PREFIX):
            layout.contract_unresolved |= _header_matches(
                name.removeprefix(UNRESOLVED_PREFIX), _CONTRACT_PATTERNS, "contract_qty"
            )
        if name.startswith("__"):
            continue
        folded = normalize_header(name)
        layout.header_names[column] = folded
        for role, patterns, weight in _ROLE_PATTERNS:
            if not _header_matches(folded, patterns, role):
                continue
            best = scored.get(role)
            if best is None or weight > best[0]:
                scored[role] = (weight, column)
    layout.columns = {role: column for role, (_weight, column) in scored.items()}
    return layout


def classify_row(
    *,
    description: str,
    unit: str,
    has_quantity: bool,
) -> RowKind:
    text = normalize_header(description)
    if not text:
        return "skip"
    if text.startswith("="):
        return "skip"
    if any(token in text for token in _GRAND):
        return "grand_total"
    if any(token in text for token in _SUBTOTAL) and not unit and not has_quantity:
        return "subtotal"
    if any(token in text for token in _SUBTOTAL) and not unit:
        return "subtotal"
    unlabeled = not unit and not has_quantity
    short = len(text) <= 80 and not any(ch.isdigit() for ch in text)
    if unlabeled and short:
        return "section"
    return "item"


def a1(layout: SheetLayout, role: str, row: int) -> str | None:
    return cell_a1(layout.col(role), row)


def _header_matches(folded: str, patterns: tuple[str, ...], role: str) -> bool:
    if folded in {"م", "مسلسل", "#", "no"}:
        return False
    for pattern in patterns:
        needle = normalize_header(pattern)
        if not needle:
            continue
        if role == "description" and needle == "بند":
            return folded in {"بند", "البند", "رقم البند"}
        if needle in folded:
            return True
    return False
