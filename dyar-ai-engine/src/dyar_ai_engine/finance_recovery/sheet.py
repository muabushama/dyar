"""Read one certificate or contract sheet into priced lines and a money footer."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from dyar_ai_engine.etl.layout import detect_layout
from dyar_ai_engine.etl.safe_calc import cell_coord
from dyar_ai_engine.etl.textnorm import normalize_header
from dyar_ai_engine.finance_recovery.trace_calc import Resolved, TraceCalc

SheetKind = Literal["certificate", "expected_certificate", "payment_request", "contract_boq"]
Scope = Literal["main", "partial"]
FooterKind = Literal[
    "gross", "discount", "deduction", "supervision", "net", "payment", "payments_total", "balance"
]

_EXACT = {
    "serial": ("م",),
    "description": ("بيان الاعمال", "description"),
    "unit": ("الوحده", "unit"),
    "contract_qty": ("كميه التعاقد", "contract qty"),
    "actual_qty": ("كميه فعليه", "executed"),
    "previous_qty": ("سابق", "السابق", "previous"),
    "current_qty": ("حالي", "الحالي", "current"),
    "cumulative_qty": ("اجمالي", "الاجمالي", "cumulative"),
    "completion": ("نسبه الانجاز", "completion"),
    "rate": ("الفئه", "rate"),
    "value": ("اجمالي تكلفه للوحده", "line value"),
    "material_rate": ("خامه",),
    "material_value": ("تكلفه الخامات",),
    "labour_rate": ("مصنعيات",),
    "labour_value": ("تكلفه المصنعيات",),
}
_TITLE_NUMBER = re.compile(r"مستخلص\s*(?:رقم)?\s*\(?(\d{1,2})")
_TOTAL = ("الاجمالي", "اجمالي", "total")
_NEW_ITEM = ("جديد", "مستجد")
_NEW_SECTION = ("مستجده", "مستحدثه")
_MONTHS = {
    name: index
    for index, names in enumerate(
        (
            ("يناير",),
            ("فبراير",),
            ("مارس",),
            ("ابريل",),
            ("مايو",),
            ("يونيو",),
            ("يوليو",),
            ("اغسطس",),
            ("سبتمبر",),
            ("اكتوبر",),
            ("نوفمبر",),
            ("ديسمبر",),
        ),
        start=1,
    )
    for name in names
}


@dataclass
class Columns:
    header_row: int
    by_role: dict[str, int] = field(default_factory=dict)
    repeated_contract_header: bool = False

    def get(self, role: str) -> int | None:
        return self.by_role.get(role)

    @property
    def split_valuation(self) -> bool:
        return all(
            self.get(role)
            for role in ("material_rate", "material_value", "labour_rate", "labour_value")
        )

    @property
    def executed(self) -> int | None:
        return self.get("current_qty") or self.get("actual_qty")


@dataclass
class Line:
    row: int
    description: str
    section: str
    unit: str
    serial: str
    new_item: bool
    contract_qty: Resolved | None
    previous_qty: Resolved | None
    current_qty: Resolved | None
    cumulative_qty: Resolved | None
    completion: Resolved | None
    completion_expected: bool
    rate: Resolved | None
    material_rate: Resolved | None
    labour_rate: Resolved | None
    template_material: Resolved | None
    template_labour: Resolved | None
    value: Resolved | None

    @property
    def zeroed_by_hand(self) -> bool:
        """A typed zero in the value cell although quantity and rate are both non-zero."""
        if self.value is None or self.value.formula or self.value.value != 0:
            return False
        operands = (self.current_qty, self.rate)
        return all(item is not None and item.value not in (None, 0) for item in operands)


@dataclass
class FooterRow:
    kind: FooterKind
    row: int
    amount: Resolved
    label: str
    note_date: str | None = None
    note_date_basis: str | None = None
    channel: str | None = None


@dataclass
class SheetMoney:
    title: str
    kind: SheetKind
    scope: Scope
    sequence: int | None
    columns: Columns
    lines: list[Line]
    footer: list[FooterRow]
    total_row: int | None
    summed_rows: set[int]
    title_date: str | None
    header_date: str | None
    calc: TraceCalc

    def rows(self, kind: FooterKind) -> list[FooterRow]:
        return [item for item in self.footer if item.kind == kind]

    def one(self, kind: FooterKind) -> FooterRow | None:
        found = self.rows(kind)
        return found[-1] if found else None


def read_sheet(sheet: Any, *, contract_file: bool = False) -> SheetMoney | None:
    columns = find_columns(sheet)
    if columns is None:
        return None
    calc = TraceCalc(sheet)
    kind, scope, sequence = classify_title(sheet.title, columns, contract_file=contract_file)
    total_row = _total_row(sheet, columns)
    last = (total_row or sheet.max_row + 1) - 1
    lines = _lines(sheet, columns, calc, last, kind)
    footer = _footer(sheet, columns, calc, total_row) if total_row else []
    summed: set[int] = set()
    gross = next((item for item in footer if item.kind == "gross"), None)
    if gross is not None:
        value_column = columns.get("value")
        for column, row in calc.summed_rows(_column_of(gross.amount.cell), gross.row):
            if column == value_column:
                summed.add(row)
    return SheetMoney(
        title=sheet.title,
        kind=kind,
        scope=scope,
        sequence=sequence,
        columns=columns,
        lines=lines,
        footer=footer,
        total_row=total_row,
        summed_rows=summed,
        title_date=date_from_text(_TITLE_NUMBER.sub(" ", normalize_header(sheet.title))),
        header_date=_header_date(sheet, columns.header_row),
        calc=calc,
    )


def find_columns(sheet: Any) -> Columns | None:
    limit = min(sheet.max_row, 20)
    for row in range(1, limit + 1):
        names = [
            normalize_header(str(sheet.cell(row, column).value or "")).rstrip(" -")
            for column in range(1, min(sheet.max_column, 30) + 1)
        ]
        if not any(name in _EXACT["description"] for name in names):
            continue
        found = Columns(header_row=row)
        below = [
            normalize_header(str(sheet.cell(row + 1, column).value or "")).rstrip(" -")
            for column in range(1, min(sheet.max_column, 30) + 1)
        ]
        for role, options in _EXACT.items():
            hits = [i for i, name in enumerate(names, start=1) if name in options]
            hits = hits or [
                i for i, name in enumerate(below, start=1) if name in options and role != "serial"
            ]
            if hits:
                found.by_role[role] = hits[0]
            if role == "contract_qty" and len(hits) > 1:
                found.repeated_contract_header = True
                layout = detect_layout(sheet)
                settled = None if layout.contract_unresolved else layout.contracted_col()
                if settled is None:
                    del found.by_role[role]
                else:
                    found.by_role[role] = settled
        if any(name in _EXACT["current_qty"] + _EXACT["previous_qty"] for name in below):
            found.header_row = row + 1
        rate = found.get("rate")
        if rate is None and found.split_valuation:
            return found
        return found if rate is not None and found.get("value") is not None else None
    return None


def classify_title(
    title: str, columns: Columns, *, contract_file: bool
) -> tuple[SheetKind, Scope, int | None]:
    text = normalize_header(title)
    scope: Scope = "partial" if "فقط" in text else "main"
    match = _TITLE_NUMBER.search(text)
    sequence = int(match.group(1)) if match else None
    if contract_file or columns.executed is None:
        return "contract_boq", scope, None
    if "متوقع" in text:
        return "expected_certificate", scope, sequence
    if "مطلوب" in text:
        return "payment_request", "partial", sequence
    return "certificate", scope, sequence


def _label(sheet: Any, row: int) -> str:
    parts = [sheet.cell(row, column).value for column in (1, 2)]
    return normalize_header(" ".join(str(part) for part in parts if isinstance(part, str)))


def _total_row(sheet: Any, columns: Columns) -> int | None:
    money = [column for column in (columns.get("value"), columns.get("rate")) if column]
    for row in range(columns.header_row + 1, sheet.max_row + 1):
        if sheet.row_dimensions[row].hidden or not _label(sheet, row).startswith(_TOTAL):
            continue
        for column in money:
            raw = sheet.cell(row, column).value
            if isinstance(raw, str) and raw.upper().replace(" ", "").startswith("=SUM("):
                return row
    return None


def _merged_text(sheet: Any, column: int, row: int) -> str:
    value = sheet.cell(row, column).value
    if value is None:
        for area in sheet.merged_cells.ranges:
            if (
                area.min_col <= column <= area.max_col
                and area.min_row <= row <= area.max_row
                and area.max_row > area.min_row
            ):
                value = sheet.cell(area.min_row, area.min_col).value
                break
    return "" if value is None else str(value).strip()


def _lines(sheet: Any, columns: Columns, calc: TraceCalc, last: int, kind: SheetKind) -> list[Line]:
    lines: list[Line] = []
    section = ""
    new_section = False
    quantity_roles = ("actual_qty", "previous_qty", "current_qty")
    for row in range(columns.header_row + 1, last + 1):

        def read(role: str, row: int = row) -> Resolved | None:
            return calc.resolve(columns.get(role), row)

        rate = read("rate")
        value = read("value")
        split = (read("material_rate"), read("labour_rate")) if columns.split_valuation else None
        description = _merged_text(sheet, columns.get("description") or 2, row)
        quantities = [read(role) for role in quantity_roles]
        priced = rate is not None or bool(split and any(split))
        if not priced and not any(quantities) and (value is None or not value.value):
            if description and len(description) <= 80:
                section = normalize_header(description)
                new_section = any(token in section for token in _NEW_SECTION)
            continue
        if split is not None:
            rate = _split_rate(split)
        serial = str(sheet.cell(row, columns.get("serial") or 1).value or "").strip()
        unit_column = columns.get("unit")
        hidden = _template_columns(columns)
        lines.append(
            Line(
                row=row,
                description=description,
                section=section,
                unit=str(sheet.cell(row, unit_column).value or "").strip() if unit_column else "",
                serial="" if serial.startswith("=") else serial,
                new_item=new_section or any(t in normalize_header(serial) for t in _NEW_ITEM),
                contract_qty=read("contract_qty"),
                previous_qty=read("previous_qty"),
                current_qty=None if kind == "contract_boq" else calc.resolve(columns.executed, row),
                cumulative_qty=read("cumulative_qty"),
                completion=read("completion"),
                completion_expected=columns.get("completion") is not None,
                rate=rate,
                material_rate=split[0] if split else None,
                labour_rate=split[1] if split else None,
                template_material=calc.resolve(hidden[0], row) if hidden else None,
                template_labour=calc.resolve(hidden[1], row) if hidden else None,
                value=value,
            )
        )
    return lines


def _template_columns(columns: Columns) -> tuple[int, int] | None:
    """Material and labour template columns sit directly right of contracted quantity."""
    contract = columns.get("contract_qty")
    if contract is None:
        return None
    used = set(columns.by_role.values())
    pair = (contract + 1, contract + 2)
    return None if used & set(pair) else pair


def _split_rate(split: tuple[Resolved | None, Resolved | None]) -> Resolved | None:
    material, labour = split
    if material is None or labour is None or material.value is None or labour.value is None:
        return None
    return Resolved(
        value=material.value + labour.value,
        cell=f"{material.cell}+{labour.cell}",
        formula=True,
        blank_operands=material.blank_operands + labour.blank_operands,
    )


def _footer(sheet: Any, columns: Columns, calc: TraceCalc, total_row: int) -> list[FooterRow]:
    money = [column for column in (columns.get("value"), columns.get("rate")) if column]
    money += [column for column in range(1, 20) if column not in money and column > 6]
    primary = money[:2]
    rows: list[FooterRow] = []
    closed = False
    for row in range(total_row, sheet.max_row + 1):
        if sheet.row_dimensions[row].hidden:
            continue
        label = _label(sheet, row)
        search = money if label.startswith(_TOTAL) else primary
        amount = next(
            (
                found
                for column in search
                if (found := calc.resolve(column, row)) is not None and found.value is not None
            ),
            None,
        )
        if amount is None:
            continue
        kind = _footer_kind(label, amount, first=row == total_row, closed=closed)
        if kind is None:
            continue
        closed = closed or kind in {"payments_total", "balance"}
        item = FooterRow(kind=kind, row=row, amount=amount, label=label)
        if kind == "payment":
            item.channel = payment_channel(label + " " + _notes(sheet, columns, row))
            item.note_date, item.note_date_basis = _payment_date(sheet, columns, row)
        rows.append(item)
    return rows


def _footer_kind(label: str, amount: Resolved, *, first: bool, closed: bool) -> FooterKind | None:
    if first:
        return "gross"
    if any(token in label for token in ("المطلوب", "المتبقي", "balance due")):
        return "balance"
    if "دفعات" in label and "اجمالي" in label or "اجمالي المدفوع" in label:
        return "payments_total"
    if "اشراف" in label:
        return "supervision"
    if label.startswith(("خصم", "الخصم", "نسبه الخصم", "discount")):
        return "discount" if amount.formula else "deduction"
    if label.startswith(_TOTAL):
        return "net"
    if closed or amount.formula:
        return None
    return "payment"


def _notes(sheet: Any, columns: Columns, row: int) -> str:
    start = (columns.get("value") or 10) + 1
    return normalize_header(
        " ".join(
            str(value)
            for column in range(start, min(start + 6, sheet.max_column + 1))
            if isinstance(value := sheet.cell(row, column).value, str) and value[0:1] != "="
        )
    )


def payment_channel(text: str) -> str:
    if any(token in text for token in ("مشتر", "شراء", "توريدات", "سيراميك")):
        return "materials_purchase"
    if any(token in text for token in ("تحويل", "تجويل", "انستا", "transfer")):
        return "transfer"
    if any(token in text for token in ("كاش", "نقدي", "cash")):
        return "cash"
    return "unspecified"


def _payment_date(sheet: Any, columns: Columns, row: int) -> tuple[str | None, str | None]:
    start = (columns.get("value") or 10) + 1
    for column in (2, *range(start, min(start + 6, sheet.max_column + 1))):
        value = sheet.cell(row, column).value
        if isinstance(value, (datetime, date)):
            return value.strftime("%Y-%m-%d"), f"date_cell:{cell_coord(column, row)}"
        if isinstance(value, str):
            parsed = date_from_text(value, day_first=True)
            if parsed:
                return parsed, f"text:{cell_coord(column, row)}"
    return None, None


def date_from_text(text: str, *, day_first: bool = False) -> str | None:
    """Only dates that state a year. A day and month without a year stays unknown."""
    value = normalize_header(text)
    if day_first:
        match = re.search(r"(\d{1,2})\s*[/*\-]+\s*(\d{1,2})\s*[/*\-]+\s*(20\d{2})(?!\d)", value)
        if match:
            day, month, year = (int(part) for part in match.groups())
            try:
                return date(year, month, day).isoformat()
            except ValueError:
                return None
        return None
    for name, month in _MONTHS.items():
        match = re.search(rf"(\d{{1,2}})?\s*{name}\s*-?\s*(20\d{{2}}|\d{{2}})(?!\d)", value)
        if match:
            year = int(match.group(2)) + (2000 if len(match.group(2)) == 2 else 0)
            if match.group(1) and 1 <= int(match.group(1)) <= 31:
                return f"{year:04d}-{month:02d}-{int(match.group(1)):02d}"
            return f"{year:04d}-{month:02d}"
    match = re.search(r"(?<!\d)(\d{1,2})-(20\d{2})(?!\d)", value)
    if match and 1 <= int(match.group(1)) <= 12:
        return f"{match.group(2)}-{int(match.group(1)):02d}"
    return None


def _header_date(sheet: Any, header_row: int) -> str | None:
    for row in range(1, header_row):
        for column in range(1, 4):
            value = sheet.cell(row, column).value
            if isinstance(value, (datetime, date)):
                return value.strftime("%Y-%m-%d")
    return None


def _column_of(cell: str) -> int:
    from dyar_ai_engine.etl.safe_calc import col_letters_to_index

    return col_letters_to_index(re.sub(r"\d", "", cell))


def decimal_text(value: Decimal | None) -> str | None:
    return None if value is None else format(value, "f")
