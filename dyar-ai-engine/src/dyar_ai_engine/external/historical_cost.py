"""Nigeria residential finishing cost records (Zenodo 21310227, CC BY 4.0).

These are aggregate project costs, not detailed BOQs. Currency stays NGN.
No exchange-rate conversion to Egyptian prices.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import openpyxl

from dyar_ai_engine.external.records import decimal_text

SOURCE_ID = "zenodo-21310227"
LICENSE = "CC-BY-4.0"
DOI = "10.5281/zenodo.21310227"


def normalize_historical_costs(path: Path) -> list[dict[str, Any]]:
    book = openpyxl.load_workbook(path, data_only=True)
    sheet = book[book.sheetnames[0]]
    rows: list[dict[str, Any]] = []
    for index, raw in enumerate(sheet.iter_rows(min_row=2, values_only=True), start=2):
        title = raw[0]
        if not title or str(title).strip().lower().startswith("total"):
            continue
        rows.append(
            {
                "record_id": f"{SOURCE_ID}:{title}",
                "source_id": SOURCE_ID,
                "project_id": str(title).strip(),
                "country": "NG",
                "domain": "residential_completed",
                "completion_year": str(raw[1]) if raw[1] is not None else None,
                "total_construction_cost": decimal_text(raw[2]),
                "finishes_cost": decimal_text(raw[3]),
                "cci_completion_year": decimal_text(raw[4]),
                "finishes_cost_current": decimal_text(raw[5]),
                "total_cost_current": decimal_text(raw[6]),
                "currency": "NGN",
                "egyptian_price": None,
                "label_status": "actual",
                "derived_current_costs_status": "derived",
                "record_kind": "aggregate_project_cost",
                "source_sheet": sheet.title,
                "source_row": index,
                "license": LICENSE,
                "attribution_doi": DOI,
            }
        )
    return rows
