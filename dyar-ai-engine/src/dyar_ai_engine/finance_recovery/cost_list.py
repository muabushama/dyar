"""The company's template material and labour costs, kept as one list.

The same values are copied into every project workbook, so eight projects are not eight
observations. These are not billed rates, and no certificate formula uses them.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal

from dyar_ai_engine.etl.taxonomy import normalize_unit
from dyar_ai_engine.etl.textnorm import normalize_visible
from dyar_ai_engine.finance_recovery.sheet import SheetMoney

MIN_SHARED_ITEMS = 10
MIN_AGREEMENT = Decimal("0.95")


@dataclass
class CostSheet:
    anon_id: str
    sheet_ref: str
    sheet: SheetMoney

    def pairs(self) -> dict[tuple[str, str], tuple[Decimal, Decimal, str]]:
        found: dict[tuple[str, str], tuple[Decimal, Decimal, str]] = {}
        for line in self.sheet.lines:
            material, labour = line.template_material, line.template_labour
            if material is None or labour is None or material.formula or labour.formula:
                continue
            if material.value is None or labour.value is None or not line.description:
                continue
            key = (normalize_visible(line.description), normalize_unit(line.unit))
            found.setdefault(key, (material.value, labour.value, f"{material.cell}:{labour.cell}"))
        return found


def confirm_sheets(sheets: list[CostSheet]) -> tuple[list[CostSheet], dict[str, str]]:
    """A repeated header is accepted only when its values match labelled sheets elsewhere."""
    labelled = [item for item in sheets if not item.sheet.columns.repeated_contract_header]
    accepted = [item for item in labelled if item.pairs()]
    unresolved: dict[str, str] = {}
    for item in sheets:
        if not item.sheet.columns.repeated_contract_header:
            continue
        known: dict[tuple[str, str], set[tuple[Decimal, Decimal]]] = defaultdict(set)
        for other in labelled:
            if other.anon_id == item.anon_id:
                continue
            for key, value in other.pairs().items():
                known[key].add(value[:2])
        pairs = item.pairs()
        shared = [key for key in pairs if key in known]
        agreed = sum(1 for key in shared if pairs[key][:2] in known[key])
        enough = len(shared) >= MIN_SHARED_ITEMS
        if enough and Decimal(agreed) / Decimal(len(shared)) >= MIN_AGREEMENT:
            accepted.append(item)
        else:
            unresolved[item.sheet_ref] = (
                f"header_repeats_contract_quantity; shared={len(shared)}; agreed={agreed}"
            )
    return accepted, unresolved


def build_cost_list(sheets: list[CostSheet]) -> tuple[list[dict[str, object]], dict[str, str]]:
    accepted, unresolved = confirm_sheets(sheets)
    values: dict[tuple[str, str], Counter[tuple[Decimal, Decimal]]] = defaultdict(Counter)
    cells: dict[tuple[str, str], list[str]] = defaultdict(list)
    projects: dict[tuple[str, str], set[str]] = defaultdict(set)
    labelled: set[tuple[str, str]] = set()
    dates: dict[tuple[str, str], list[str]] = defaultdict(list)
    for item in accepted:
        for key, (material, labour, cell) in item.pairs().items():
            values[key][(material, labour)] += 1
            cells[key].append(f"{item.sheet_ref}!{cell}")
            projects[key].add(item.anon_id)
            if not item.sheet.columns.repeated_contract_header:
                labelled.add(key)
            if item.sheet.header_date:
                dates[key].append(item.sheet.header_date)
    rows: list[dict[str, object]] = []
    for key in sorted(values):
        ranked = values[key].most_common()
        (material, labour), _count = ranked[0]
        conflict = len(ranked) > 1
        rows.append(
            {
                "description_normalized": key[0],
                "unit": key[1],
                "currency": "EGP",
                "material_cost": None if conflict else format(material, "f"),
                "labour_cost": None if conflict else format(labour, "f"),
                "conflict": conflict,
                "variants": [
                    {"material": format(m, "f"), "labour": format(w, "f"), "sheets": n}
                    for (m, w), n in ranked
                ],
                "sheet_count": len(cells[key]),
                "project_count": len(projects[key]),
                "sheets": cells[key],
                "meaning_basis": "labelled_header" if key in labelled else "confirmed_sheet_column",
                "price_date": None,
                "seen_in_sheets_dated": [min(dates[key]), max(dates[key])] if dates[key] else None,
                "label_status": "provisional",
                "independent_observations": 1,
            }
        )
    return rows, unresolved
