"""Count workbook function names. Never executes macros or external links."""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

from dyar_ai_engine.audit.identity import ProjectRecord
from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.audit.roles import FileRole

_FUNC = re.compile(r"\b([A-Z][A-Z0-9.]{1,20})\s*\(")


def audit_formulas(
    records: list[ProjectRecord],
    guard: HoldoutGuard,
    artifact_root: Path,
    *,
    version: str,
) -> dict[str, object]:
    names: Counter[str] = Counter()
    sheets = 0
    formulas = 0
    for record in records:
        for item in record.files:
            if item.role not in {FileRole.BOQ, FileRole.XLSX_CERTIFICATE}:
                continue
            if guard.is_holdout_target(item.path):
                continue
            try:
                book = load_workbook(item.path, data_only=False, read_only=True)
            except Exception:
                continue
            try:
                for sheet in book.worksheets:
                    sheets += 1
                    for row in sheet.iter_rows():
                        for cell in row:
                            raw = cell.value
                            if not isinstance(raw, str) or not raw.startswith("="):
                                continue
                            formulas += 1
                            for match in _FUNC.finditer(raw.upper()):
                                names[match.group(1)] += 1
            finally:
                book.close()
    payload = {
        "sheets_scanned": sheets,
        "formula_cells": formulas,
        "function_counts": dict(names.most_common(40)),
        "macros_executed": False,
        "external_links_followed": False,
        "holdout_excluded": True,
    }
    path = artifact_root / "etl" / version / "formula-audit.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    if version == "v2":
        copy = artifact_root / "mvp" / "phase7c" / "formula-audit.json"
        copy.parent.mkdir(parents=True, exist_ok=True)
        copy.write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    return payload
