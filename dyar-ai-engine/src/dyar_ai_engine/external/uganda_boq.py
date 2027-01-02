"""Normalize the Uganda residential BOQ (Figshare 30225241, CC BY 4.0).

One two-storey house. Descriptions, units and quantities are source values.
Engine family labels are provisional. No rates are present.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import openpyxl

from dyar_ai_engine.etl.taxonomy import classify_family, normalize_unit
from dyar_ai_engine.external.records import decimal_text

SOURCE_ID = "figshare-30225241"
PROJECT_ID = "uganda-residential-1sff"
LICENSE = "CC-BY-4.0"
DOI = "10.6084/m9.figshare.30225241"


def normalize_uganda_boq(path: Path) -> list[dict[str, Any]]:
    book = openpyxl.load_workbook(path, data_only=True)
    sheet = book["MODELLING"]
    section = ""
    heading = ""
    rows: list[dict[str, Any]] = []
    for index, raw in enumerate(sheet.iter_rows(min_row=1, values_only=True), start=1):
        item = raw[1] if len(raw) > 1 else None
        description = raw[2] if len(raw) > 2 else None
        unit = raw[3] if len(raw) > 3 else None
        quantity = raw[4] if len(raw) > 4 else None
        text = str(description).strip() if description is not None else ""
        if text and not item and unit is None and quantity is None:
            if text.isupper() or text.startswith("ELEMENT"):
                section = text
            else:
                heading = text
            continue
        if not item or not text or quantity is None:
            continue
        if str(item).strip().upper() in {"ITEM", "DESCRIPTION"}:
            continue
        qty = decimal_text(quantity)
        if qty is None:
            continue
        family = classify_family(text)
        rows.append(
            {
                "item_id": f"{SOURCE_ID}:MODELLING:{index}",
                "source_id": SOURCE_ID,
                "project_id": PROJECT_ID,
                "domain": "residential_new_build",
                "country": "UG",
                "section": section,
                "heading": heading,
                "item_code": str(item).strip(),
                "description_source": text,
                "description_source_lang": "en",
                "engine_family": family,
                "engine_family_status": "provisional",
                "unit_raw": str(unit).strip() if unit is not None else None,
                "unit": normalize_unit(str(unit or "")),
                "quantity": qty,
                "quantity_status": "actual",
                "row_role": "line",
                "source_sheet": "MODELLING",
                "source_row": index,
                "license": LICENSE,
                "attribution_doi": DOI,
            }
        )
    return rows
