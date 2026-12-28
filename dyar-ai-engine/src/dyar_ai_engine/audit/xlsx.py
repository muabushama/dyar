"""XLSX certificate/BOQ audit. Never assume cached formula values. Never write back."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from dyar_ai_engine.audit.issues import Issue, IssueCode
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.etl.textnorm import normalize_header

_QTY = ("qty", "quantity", "كميه", "كمية")
_RATE = ("rate", "price", "سعر", "فئة")
_DISC = ("discount", "خصم")
_PAY = ("paid", "payment", "دفع", "صرف")
_TOTAL = ("total", "amount", "الإجمالي", "اجمالي", "المجموع")
_UNIT = ("unit", "uom", "وحدة")
_DATE = ("price date", "date", "تاريخ")


def audit_xlsx(path: Path, *, anon_id: str, role: FileRole) -> list[Issue]:
    from openpyxl import load_workbook

    issues: list[Issue] = []
    workbook = load_workbook(path, data_only=False, read_only=False)
    try:
        cached = load_workbook(path, data_only=True, read_only=True)
        try:
            for sheet in workbook.worksheets:
                cache_sheet = cached[sheet.title] if sheet.title in cached.sheetnames else None
                issues.extend(
                    _audit_sheet(sheet, cache_sheet, anon_id=anon_id, role=role, filename=path.name)
                )
        finally:
            cached.close()
    finally:
        workbook.close()
    return issues


def _audit_sheet(
    sheet: Any,
    cache_sheet: Any,
    *,
    anon_id: str,
    role: FileRole,
    filename: str,
) -> list[Issue]:
    issues: list[Issue] = []
    if sheet.merged_cells.ranges:
        issues.append(
            Issue(
                code=IssueCode.MERGED_CELLS,
                anon_id=anon_id,
                role=str(role),
                detail=f"{filename}:{sheet.title} merged ranges={len(sheet.merged_cells.ranges)}",
            )
        )
    headers, header_idx = _headers(sheet)
    if role is FileRole.XLSX_CERTIFICATE and not _has_any(headers, _DATE):
        issues.append(
            Issue(
                code=IssueCode.MISSING_PRICE_DATE,
                anon_id=anon_id,
                role=str(role),
                detail=f"{filename}:{sheet.title}",
            )
        )
    units = set()
    formula_count = 0
    for row in sheet.iter_rows(min_row=header_idx + 1):
        for cell in row:
            if isinstance(cell.value, str) and cell.value.startswith("="):
                formula_count += 1
                cached_value = None
                if cache_sheet is not None:
                    cached_value = cache_sheet.cell(cell.row, cell.column).value
                if cached_value is None:
                    issues.append(
                        Issue(
                            code=IssueCode.FORMULA_WITHOUT_CACHE,
                            anon_id=anon_id,
                            role=str(role),
                            detail=f"{filename}:{sheet.title}!{cell.coordinate}",
                        )
                    )
                elif _as_decimal(cached_value) is not None:
                    issues.append(
                        Issue(
                            code=IssueCode.CACHED_FORMULA_UNTRUSTED,
                            anon_id=anon_id,
                            role=str(role),
                            detail=f"{filename}:{sheet.title}!{cell.coordinate}",
                        )
                    )
        qty = _row_value(sheet, headers, row[0].row, _QTY)
        rate = _row_value(sheet, headers, row[0].row, _RATE)
        total = _row_value(sheet, headers, row[0].row, _TOTAL)
        unit = _row_text(sheet, headers, row[0].row, _UNIT)
        if unit:
            units.add(unit.strip().lower())
        if qty is not None and rate is not None and total is not None:
            expected = qty * rate
            disc = _row_value(sheet, headers, row[0].row, _DISC)
            if disc is not None:
                expected = expected - disc
            if expected != total:
                issues.append(
                    Issue(
                        code=IssueCode.SUSPICIOUS_CALC,
                        anon_id=anon_id,
                        role=str(role),
                        detail=f"{filename}:{sheet.title} row={row[0].row}",
                    )
                )
    if _has_any(headers, _UNIT) and len(units) > 1:
        issues.append(
            Issue(
                code=IssueCode.UNIT_INCONSISTENCY,
                anon_id=anon_id,
                role=str(role),
                detail=f"{filename}:{sheet.title} distinct_units={len(units)}",
            )
        )
    if formula_count == 0 and role is FileRole.XLSX_CERTIFICATE:
        issues.append(
            Issue(
                code=IssueCode.NO_FORMULAS,
                anon_id=anon_id,
                role=str(role),
                detail=f"{filename}:{sheet.title}",
            )
        )
    financial_groups = (_QTY, _RATE, _DISC, _PAY, _TOTAL)
    has_financial = any(_has_any(headers, group) for group in financial_groups)
    if role is FileRole.XLSX_CERTIFICATE and not has_financial:
        issues.append(
            Issue(
                code=IssueCode.INCOMPLETE_SCOPE,
                anon_id=anon_id,
                role=str(role),
                detail=f"{filename}:{sheet.title} no quantity/rate/total headers",
            )
        )
    if role is FileRole.BOQ and not _has_any(headers, _QTY):
        issues.append(
            Issue(
                code=IssueCode.INCOMPLETE_SCOPE,
                anon_id=anon_id,
                role=str(role),
                detail=f"{filename}:{sheet.title} missing quantity column",
            )
        )
    return issues


def _headers(sheet: Any) -> tuple[dict[int, str], int]:
    needles = _QTY + _RATE + _DISC + _PAY + _TOTAL + _UNIT + _DATE
    max_scan = min(int(sheet.max_row or 1), 20)
    best_row = 1
    best_hits = -1
    for row_idx in range(1, max_scan + 1):
        hits = 0
        for cell in sheet[row_idx]:
            if cell.value is None:
                continue
            text = normalize_header(str(cell.value))
            if any(normalize_header(token) in text for token in needles):
                hits += 1
        if hits > best_hits:
            best_hits = hits
            best_row = row_idx
    mapping: dict[int, str] = {}
    for cell in sheet[best_row]:
        if cell.value is None:
            continue
        mapping[cell.column] = normalize_header(str(cell.value))
    return mapping, best_row


def _has_any(headers: dict[int, str], needles: tuple[str, ...]) -> bool:
    blob = " ".join(headers.values())
    return any(token in blob for token in needles)


def _column(headers: dict[int, str], needles: tuple[str, ...]) -> int | None:
    for col, name in headers.items():
        if any(token in name for token in needles):
            return col
    return None


def _row_value(
    sheet: Any,
    headers: dict[int, str],
    row: int,
    needles: tuple[str, ...],
) -> Decimal | None:
    col = _column(headers, needles)
    if col is None:
        return None
    return _as_decimal(sheet.cell(row, col).value)


def _row_text(sheet: Any, headers: dict[int, str], row: int, needles: tuple[str, ...]) -> str:
    col = _column(headers, needles)
    if col is None:
        return ""
    value = sheet.cell(row, col).value
    return "" if value is None else str(value)


def _as_decimal(value: object) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, float):
        # Audit comparison only; commercial money still uses Decimal in engine outputs.
        return Decimal(str(value))
    if isinstance(value, str) and value.startswith("="):
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
