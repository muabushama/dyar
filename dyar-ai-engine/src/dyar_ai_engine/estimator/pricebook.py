"""Apply an approved price book. Only approved, dated, EGP rows with an exact match are used."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

from openpyxl import Workbook, load_workbook

from dyar_ai_engine.estimator.calc import round_money
from dyar_ai_engine.estimator.types import EstimateLine, EstimatorError
from dyar_ai_engine.etl.taxonomy import normalize_unit
from dyar_ai_engine.etl.textnorm import normalize_header, normalize_visible
from dyar_ai_engine.mvp.types import PredictedLine

MAX_ROWS = 20000
MAX_COLUMNS = 60
MAX_RATE = Decimal("1000000000")
TEMPLATE_HEADERS = (
    "كود البند",
    "بيان الأعمال",
    "الوحدة",
    "تكلفة الخامات",
    "تكلفة المصنعية",
    "سعر الوحدة",
    "العملة",
    "تاريخ السريان",
    "حالة الاعتماد",
)
_COLUMNS: dict[str, tuple[str, ...]] = {
    "code": ("كود البند", "item_code", "code"),
    "description": ("بيان الأعمال", "وصف البند", "description"),
    "unit": ("الوحدة", "unit"),
    "material": ("تكلفة الخامات", "material_cost"),
    "labor": ("تكلفة المصنعية", "labor_cost"),
    "rate": ("سعر الوحدة", "الفئة", "contractual_rate", "unit_rate"),
    "currency": ("العملة", "currency"),
    "date": ("تاريخ السريان", "effective_date"),
    "status": ("حالة الاعتماد", "approval_status"),
}
_APPROVED = {"معتمد", "approved"}
_EGP = {"", "egp", "جنيه", "جنيه مصري", "ج.م"}


@dataclass(frozen=True)
class BookRow:
    reference: str
    code: str
    description: str
    unit: str
    material: Decimal | None
    labor: Decimal | None
    rate: Decimal | None
    effective: date


@dataclass
class PriceBookData:
    rows: list[BookRow] = field(default_factory=list)
    skipped: dict[str, int] = field(default_factory=dict)

    def skip(self, reason: str) -> None:
        self.skipped[reason] = self.skipped.get(reason, 0) + 1

    def match(self, code: str, description: str, unit: str) -> BookRow | None:
        """Exact code first, then identical normalized description. Never a fuzzy match."""
        wanted = normalize_visible(description)
        same_unit = [row for row in self.rows if row.unit == normalize_unit(unit)]
        hits = [row for row in same_unit if row.code and row.code == code] or [
            row for row in same_unit if row.description and row.description == wanted
        ]
        return max(hits, key=lambda row: (row.effective, row.reference), default=None)


def load_price_book(path: Path, *, today: date | None = None) -> PriceBookData:
    as_of = today or datetime.now(UTC).date()
    book = PriceBookData()
    records = _sqlite_records(path) if path.suffix == ".sqlite" else _xlsx_records(path, book)
    for reference, record in records:
        row = _row(reference, record, as_of, book)
        if row is not None:
            book.rows.append(row)
    return book


def apply_price_book(
    lines: list[EstimateLine], book: PriceBookData
) -> tuple[list[EstimateLine], dict[str, int]]:
    counts = {"rows_usable": len(book.rows), "lines_priced": 0}
    counts.update({f"skipped_{name}": count for name, count in sorted(book.skipped.items())})
    updated: list[EstimateLine] = []
    for line in lines:
        row = book.match(line.item_code, line.description, line.unit)
        if row is None or row.rate is None:
            updated.append(line)
            continue
        counts["lines_priced"] += 1
        # The historical split belongs to another rate, so a missing split stays unknown.
        updated.append(
            line.model_copy(
                update={
                    "unit_rate": row.rate,
                    "material_cost": row.material,
                    "labor_cost": row.labor,
                    "rate_source": "approved_price_book",
                    "price_reference": f"{row.reference} · {row.effective.isoformat()}",
                }
            )
        )
    return updated, counts


def price_predicted_lines(lines: list[PredictedLine], path: Path) -> list[PredictedLine]:
    """Same rule for the older `predict` command, which used to label but ignore the book."""
    book = load_price_book(path)
    priced: list[PredictedLine] = []
    for line in lines:
        row = book.match(line.item_code, line.description_ar, line.unit)
        if row is None or row.rate is None:
            priced.append(line)
            continue
        total = (
            None if line.quantity is None else (line.quantity * row.rate).quantize(Decimal("0.01"))
        )
        missing = [
            name for name in line.missing if name not in {"unit_rate", "no_historical_rate"}
        ]
        status = line.review_status
        if total is not None and status == "unresolved":
            status = "ok" if line.inclusion == "required" else "review"
        priced.append(
            line.model_copy(
                update={
                    "unit_rate": row.rate,
                    "material_cost": row.material,
                    "labor_cost": row.labor,
                    "unit_rate_source": "approved_price_book",
                    "line_total": total,
                    "total_complete": total is not None,
                    "missing": missing,
                    "review_status": status,
                    "evidence": [
                        *(e for e in line.evidence if e != "historical_unit_rate undated"),
                        f"approved_price_book {row.reference}",
                    ],
                }
            )
        )
    return priced


def write_template(path: Path) -> Path:
    book = Workbook()
    sheet = book.active
    sheet.title = "دفتر الأسعار"
    sheet.sheet_view.rightToLeft = True
    sheet.append(list(TEMPLATE_HEADERS))
    for index in range(1, len(TEMPLATE_HEADERS) + 1):
        sheet.column_dimensions[sheet.cell(1, index).column_letter].width = 22
    book.save(path)
    return path


def _row(
    reference: str, record: dict[str, object], as_of: date, book: PriceBookData
) -> BookRow | None:
    if any(isinstance(value, str) and value.startswith("=") for value in record.values()):
        book.skip("formula")
        return None
    if normalize_visible(str(record.get("status") or "")) not in _APPROVED:
        book.skip("not_approved")
        return None
    if normalize_visible(str(record.get("currency") or "")) not in _EGP:
        book.skip("currency")
        return None
    effective = _date(record.get("date"))
    if effective is None or effective > as_of:
        book.skip("date")
        return None
    try:
        rate = _money(record.get("rate"))
        material = _money(record.get("material"))
        labor = _money(record.get("labor"))
    except (InvalidOperation, ValueError):
        book.skip("number")
        return None
    code = str(record.get("code") or "").strip()
    description = normalize_visible(str(record.get("description") or ""))
    unit = str(record.get("unit") or "").strip()
    if rate is None or not unit or not (code or description):
        book.skip("incomplete")
        return None
    return BookRow(
        reference, code, description, normalize_unit(unit), material, labor, rate, effective
    )


def _xlsx_records(path: Path, book: PriceBookData) -> Iterable[tuple[str, dict[str, object]]]:
    try:
        workbook = load_workbook(path, read_only=True, data_only=False, keep_links=False)
    except Exception as exc:
        raise EstimatorError("تعذرت قراءة دفتر الأسعار.") from exc
    try:
        records: list[tuple[str, dict[str, object]]] = []
        recognised = False
        for sheet in workbook.worksheets:
            columns: dict[str, int] | None = None
            rows = sheet.iter_rows(max_row=MAX_ROWS, max_col=MAX_COLUMNS, values_only=True)
            for number, values in enumerate(rows, start=1):
                if columns is None:
                    columns = _header(values) if number <= 20 else None
                    recognised = recognised or columns is not None
                    if number >= 20 and columns is None:
                        break
                    continue
                if all(value in (None, "") for value in values):
                    continue
                records.append(
                    (
                        f"صف {number}",
                        {name: values[index] for name, index in columns.items()},
                    )
                )
        if not recognised:
            raise EstimatorError(
                "دفتر الأسعار لا يحتوي على الأعمدة المطلوبة. استخدم النموذج المتاح للتنزيل."
            )
        return records
    except EstimatorError:
        raise
    except Exception as exc:
        raise EstimatorError("تعذرت قراءة دفتر الأسعار.") from exc
    finally:
        workbook.close()


def _header(values: tuple[object, ...]) -> dict[str, int] | None:
    names = {
        normalize_header(str(value)): index
        for index, value in enumerate(values)
        if value is not None
    }
    found = {
        field_name: names[normalize_header(option)]
        for field_name, options in _COLUMNS.items()
        for option in reversed(options)
        if normalize_header(option) in names
    }
    needed = {"unit", "rate", "date", "status"}
    return found if needed <= set(found) and {"code", "description"} & set(found) else None


def _sqlite_records(path: Path) -> Iterable[tuple[str, dict[str, object]]]:
    """Read-only: PriceBook would run DDL against an untrusted file."""
    connection = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro&immutable=1", uri=True)
    try:
        connection.execute("PRAGMA trusted_schema = OFF")
        kind = connection.execute(
            "SELECT type FROM sqlite_master WHERE name = 'price_entries'"
        ).fetchone()
        if kind is None or kind[0] != "table":
            raise EstimatorError("قاعدة بيانات الأسعار لا تحتوي على جدول الأسعار المطلوب.")
        rows = connection.execute(
            "SELECT entry_id, item_code, spec, unit, material_cost, labor_cost, "
            "contractual_rate, currency, effective_date, approval_status FROM price_entries "
            "WHERE project_anon_id IS NULL LIMIT ?",
            (MAX_ROWS,),
        ).fetchall()
    except sqlite3.Error as exc:
        raise EstimatorError("تعذرت قراءة قاعدة بيانات الأسعار.") from exc
    finally:
        connection.close()
    names = ("code", "description", "unit", "material", "labor", "rate", "currency", "date")
    return [
        (str(row[0]), dict(zip((*names, "status"), row[1:], strict=True))) for row in rows
    ]


def _money(value: object) -> Decimal | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise ValueError("boolean is not a price")
    amount = Decimal(str(value).strip())
    if not amount.is_finite() or amount < 0 or amount > MAX_RATE:
        raise ValueError("price out of range")
    return round_money(amount)


def _date(value: object) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value).strip()[:10])
    except ValueError:
        return None
