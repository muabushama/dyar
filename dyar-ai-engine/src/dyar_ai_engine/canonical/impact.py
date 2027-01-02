"""Rank open canonical mappings by contracted-scope impact. Never confirms a pair."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

import pandas as pd
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

from dyar_ai_engine.canonical.mapping import MAPPING_VERSION, Pair, SourceItem
from dyar_ai_engine.canonical.normalize import unit_class
from dyar_ai_engine.canonical.review import DECISIONS, FLAGS_AR, REASONS_AR, fingerprint
from dyar_ai_engine.schema.values import Presence

PARETO_SHARE = Decimal("0.5")
CANDIDATE_SHEET = "مرشحون للمراجعة"
CONFIRMED_SHEET = "مؤكد مسبقا"
SPEC_SHEETS = {
    "size": "فروقات المقاس",
    "unit": "فروقات الوحدة",
    "room": "فروقات الغرفة",
    "material": "فروقات الخامة",
    "scope": "فروقات النطاق",
    "other": "فروق أخرى مثبتة",
}
SPEC_GROUP = {
    "different_dimension_or_number": "size",
    "different_unit": "unit",
    "different_room": "room",
    "different_material": "material",
    "different_scope_of_work": "scope",
}
SPEC_REASONS_AR = {
    "different_dimension_or_number": "مقاس أو رقم مختلف",
    "different_unit": "وحدة مختلفة",
    "different_room": "غرفة مختلفة",
    "different_material": "خامة مختلفة",
    "different_scope_of_work": "نطاق عمل مختلف",
    "different_object": "عنصر مختلف",
    "different_surface": "سطح مختلف",
    "different_exclusion": "استثناء مختلف",
    "different_ordinal": "ترتيب مختلف",
    "different_code_or_brand": "كود أو ماركة مختلفة",
}
CANDIDATE_HEADERS = (
    "م",
    "الوصف الأول",
    "الوحدة الأولى",
    "الوصف الثاني",
    "الوحدة الثانية",
    "سبب الاقتراح",
    "ما يجب الانتباه إليه",
    "عدد المشاريع",
    "كمية تعاقد موجبة",
    "القيمة المتأثرة (تقريبية)",
    "الحالة",
    "القرار",
    "ملاحظات",
    "معرف",
    "بصمة",
)
SPEC_HEADERS = (
    "م",
    "الوصف الأول",
    "الوحدة الأولى",
    "الوصف الثاني",
    "الوحدة الثانية",
    "نوع الفرق",
    "عدد المشاريع",
    "كمية تعاقد موجبة",
    "القيمة المتأثرة (تقريبية)",
    "معرف",
)
CONFIRMED_HEADERS = (
    "م",
    "الوصف الأول",
    "الوحدة الأولى",
    "الوصف الثاني",
    "الوحدة الثانية",
    "سبب التأكيد",
    "عدد المشاريع",
    "معرف",
)
STATUS_PROVISIONAL = "مؤقت — غير مؤكد"
EMBEDDING_REASON = "similar_meaning_embedding_only"


@dataclass(frozen=True)
class Impact:
    """Contracted-scope weight of one old identity. Missing stays missing."""

    positive_quantity: bool
    recovered_value: Decimal | None
    unmatched_contracted: bool
    projects: int


@dataclass(frozen=True)
class RankedPair:
    pair: Pair
    recovered_value: Decimal | None
    positive_quantity: bool
    unmatched_contracted: bool
    projects: int
    embedding_only: bool
    spec_group: str | None = None


def contracted_impacts(
    items: Sequence[SourceItem],
    contracted: pd.DataFrame,
    prices: pd.DataFrame,
) -> dict[str, Impact]:
    """Positive contracted quantity, and quantity times a recovered rate when both exist.

    Billed quantities are ignored. A missing rate leaves the value absent.
    """
    rows = {item.catalog_key: item for item in items}
    rates = _present_amounts(prices, "amount")
    quantities = _positive_quantities(contracted)
    values: dict[str, Decimal] = {}
    positive: set[str] = set()
    for (anon, key), quantity in quantities.items():
        if key not in rows:
            continue
        positive.add(key)
        rate = rates.get((anon, key))
        if rate is None:
            continue
        values[key] = max(values.get(key, Decimal("0")), abs(quantity * rate))
    spread = contracted.groupby("catalog_key")["anon_id"].nunique().to_dict()
    contracted_positive_single = {
        key
        for key in positive
        if int(spread.get(key, 0)) == 1
    }
    return {
        item.catalog_key: Impact(
            positive_quantity=item.catalog_key in positive,
            recovered_value=values.get(item.catalog_key),
            unmatched_contracted=item.catalog_key in contracted_positive_single,
            projects=len(item.projects),
        )
        for item in items
    }


def eligible_candidates(
    items: Sequence[SourceItem],
    pairs: Sequence[Pair],
    impacts: Mapping[str, Impact],
) -> list[RankedPair]:
    """Open candidate pairs that can move contracted scope. Confirmed pairs stay out."""
    return _eligible(items, pairs, impacts, relation="candidate_review")


def eligible_specification_differences(
    items: Sequence[SourceItem],
    pairs: Sequence[Pair],
    impacts: Mapping[str, Impact],
) -> list[RankedPair]:
    """Stated specification differences. These never enter the candidate merge list."""
    return _eligible(items, pairs, impacts, relation="distinct_specification")


def rank_by_contracted_impact(rows: Sequence[RankedPair]) -> list[RankedPair]:
    """Recovered contracted value first, then unmatched contracted recovery, then spread."""

    def _rank(row: RankedPair) -> tuple[int, Decimal, int, int, str]:
        valued = 0 if row.recovered_value is not None else 1
        money = row.recovered_value if row.recovered_value is not None else Decimal("0")
        unmatched = 0 if row.unmatched_contracted else 1
        return (valued, -money, unmatched, -row.projects, row.pair.pair_id)

    return sorted(rows, key=_rank)


def high_impact_prefix(
    ranked: Sequence[RankedPair], *, share: Decimal = PARETO_SHARE
) -> list[RankedPair]:
    """Smallest prefix whose recovered contracted values cover `share` of the ranked pool."""
    valued = [row for row in ranked if row.recovered_value is not None]
    total = sum((row.recovered_value or Decimal("0") for row in valued), Decimal("0"))
    if total <= 0:
        return list(ranked)
    chosen: list[RankedPair] = []
    covered = Decimal("0")
    for row in ranked:
        chosen.append(row)
        if row.recovered_value is not None:
            covered += row.recovered_value
        if covered / total >= share:
            break
    return chosen


def confirmed_pairs(pairs: Sequence[Pair]) -> list[Pair]:
    return [pair for pair in pairs if pair.relation == "confirmed_equivalent"]


def review_counts(
    pairs: Sequence[Pair],
    high_impact: Sequence[RankedPair],
    high_impact_specs: Sequence[RankedPair],
) -> dict[str, int]:
    candidates = [pair for pair in pairs if pair.relation == "candidate_review"]
    confirmed = confirmed_pairs(pairs)
    embedding = [row for row in high_impact if row.embedding_only]
    spec_counts = {name: 0 for name in SPEC_SHEETS}
    for row in high_impact_specs:
        spec_counts[row.spec_group or "other"] += 1
    return {
        "candidate_pairs": len(candidates),
        "high_impact_candidates": len(high_impact),
        "high_impact_embedding_only": len(embedding),
        "provisional_candidates": len(candidates),
        "already_confirmed_pairs": len(confirmed),
        "already_confirmed_identities": len(
            {key for pair in confirmed for key in (pair.left, pair.right)}
        ),
        "high_impact_specification_differences": len(high_impact_specs),
        "high_impact_size": spec_counts["size"],
        "high_impact_unit": spec_counts["unit"],
        "high_impact_room": spec_counts["room"],
        "high_impact_material": spec_counts["material"],
        "high_impact_scope": spec_counts["scope"],
        "high_impact_other_specification": spec_counts["other"],
        "owner_approved_pairs": 0,
    }


def catalog_key_lookup(catalog: pd.DataFrame) -> dict[tuple[str, str], str]:
    """Map a normalized description and unit class to the current catalog key."""
    found: dict[tuple[str, str], str] = {}
    for row in catalog.to_dict("records"):
        key = (
            str(row["description_normalized"] or ""),
            unit_class(str(row["unit"] or "")) or "",
        )
        current = str(row["catalog_key"])
        previous = found.get(key)
        if previous is not None and previous != current:
            raise ValueError("catalog description and unit are not unique")
        found[key] = current
    return found


def resolve_catalog_key(
    lookup: Mapping[tuple[str, str], str], description: str, unit: str | None
) -> str:
    key = (str(description), unit_class(unit) or "")
    if key not in lookup:
        raise KeyError("matching text is not in the current catalog")
    return lookup[key]


def write_impact_workbook(
    path: Path,
    items: Sequence[SourceItem],
    high_impact: Sequence[RankedPair],
    specification_differences: Sequence[RankedPair],
    confirmed: Sequence[Pair],
) -> Path:
    """Private owner workbook. Decisions start empty. Specification differences stay apart."""
    rows = {item.catalog_key: item for item in items}
    book = Workbook()
    guide = book.active
    guide.title = "تعليمات"
    guide.sheet_view.rightToLeft = True
    guide.column_dimensions["A"].width = 110
    for index, text in enumerate(
        (
            "مراجعة التطابق عالي الأثر على الكميات التعاقدية",
            (
                f"مرشحون عالو الأثر: {len(high_impact)}. "
                "الترتيب حسب الكمية التعاقدية الموجبة ثم القيمة حيث وُجد سعر مسترجع."
            ),
            "كل المرشحين مؤقتون. لا يُعتمد تطابق من التشابه وحده، ولا من النموذج وحده.",
            "التأكيد السابق يبقى فقط حيث أكدته القواعد الصارمة الحالية.",
            "فروقات المقاس والوحدة والغرفة والخامة والنطاق في أوراق منفصلة، وليست مرشحة للدمج.",
            "اختر القرار من القائمة: نفس البند، بند مختلف، غير متأكد. الصف الفارغ لا يغيّر شيئاً.",
            "ملف خاص: يحتوي على أوصاف وقيم من مشاريع الشركة. لا يُرسل خارجها.",
        ),
        1,
    ):
        cell = guide.cell(index, 1, text)
        cell.font = Font(bold=index == 1, size=16 if index == 1 else 12)
        cell.alignment = Alignment(horizontal="right", wrap_text=True, readingOrder=2)

    _write_candidate_sheet(book, rows, high_impact)
    grouped: dict[str, list[RankedPair]] = {name: [] for name in SPEC_SHEETS}
    for row in specification_differences:
        grouped[row.spec_group or "other"].append(row)
    for name, title in SPEC_SHEETS.items():
        _write_spec_sheet(book, title, rows, grouped[name])
    _write_confirmed_sheet(book, rows, confirmed)

    meta = book.create_sheet("meta")
    meta.sheet_state = "hidden"
    meta.append(["mapping_version", MAPPING_VERSION])
    meta.append(["owner_approved_pairs", 0])
    meta.append(["canonical_promoted", 0])
    book.active = 1
    guide.sheet_view.tabSelected = False
    path.parent.mkdir(parents=True, exist_ok=True)
    book.save(path)
    return path


def _eligible(
    items: Sequence[SourceItem],
    pairs: Sequence[Pair],
    impacts: Mapping[str, Impact],
    *,
    relation: str,
) -> list[RankedPair]:
    rows = {item.catalog_key: item for item in items}
    found = []
    for pair in pairs:
        if pair.relation != relation:
            continue
        left, right = rows[pair.left], rows[pair.right]
        if not (left.projects - right.projects) and not (right.projects - left.projects):
            continue
        left_impact, right_impact = impacts[pair.left], impacts[pair.right]
        if not (left_impact.positive_quantity or right_impact.positive_quantity):
            continue
        values = [
            impact.recovered_value
            for impact in (left_impact, right_impact)
            if impact.recovered_value is not None
        ]
        found.append(
            RankedPair(
                pair=pair,
                recovered_value=max(values) if values else None,
                positive_quantity=True,
                unmatched_contracted=(
                    left_impact.unmatched_contracted or right_impact.unmatched_contracted
                ),
                projects=len(left.projects | right.projects),
                embedding_only=pair.reason == EMBEDDING_REASON,
                spec_group=SPEC_GROUP.get(pair.reason, "other")
                if relation == "distinct_specification"
                else None,
            )
        )
    return found


def _positive_quantities(contracted: pd.DataFrame) -> dict[tuple[str, str], Decimal]:
    found: dict[tuple[str, str], Decimal] = {}
    present = contracted[contracted["quantity.presence"].astype(str) == str(Presence.PRESENT)]
    for row in present.to_dict("records"):
        quantity = Decimal(str(row["quantity.value"]))
        if quantity > 0:
            found[(str(row["anon_id"]), str(row["catalog_key"]))] = quantity
    return found


def _present_amounts(frame: pd.DataFrame, column: str) -> dict[tuple[str, str], Decimal]:
    found = frame[frame[f"{column}.presence"].astype(str) == str(Presence.PRESENT)]
    return {
        (str(row["anon_id"]), str(row["catalog_key"])): Decimal(str(row[f"{column}.value"]))
        for row in found.to_dict("records")
    }


def _shown_unit(item: SourceItem) -> str:
    return item.unit if item.features.unit else "غير مذكورة"


def _style_header(sheet, headers: Sequence[str], widths: Sequence[int]) -> None:
    head = PatternFill("solid", fgColor="1F4E5F")
    for column, (title, width) in enumerate(zip(headers, widths, strict=True), 1):
        cell = sheet.cell(1, column, title)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head
        cell.alignment = Alignment(
            horizontal="center", vertical="center", wrap_text=True, readingOrder=2
        )
        sheet.column_dimensions[cell.column_letter].width = width
    sheet.row_dimensions[1].height = 34
    sheet.sheet_view.rightToLeft = True
    sheet.freeze_panes = "A2"
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.print_title_rows = "1:1"


def _write_text_row(sheet, index: int, values: Sequence[object], money_col: int | None) -> None:
    thin = Side(style="thin", color="D0D0D0")
    for column, value in enumerate(values, 1):
        cell = sheet.cell(index + 1, column)
        cell.value = value
        if isinstance(value, str):
            cell.data_type = "s"
        cell.alignment = Alignment(
            horizontal="right" if column in {2, 4, 6, 7} else "center",
            vertical="center",
            wrap_text=True,
            readingOrder=2,
        )
        cell.border = Border(top=thin, bottom=thin, left=thin, right=thin)
        if money_col is not None and column == money_col and isinstance(value, Decimal):
            cell.number_format = "#,##0"


def _write_candidate_sheet(
    book: Workbook, rows: Mapping[str, SourceItem], chosen: Sequence[RankedPair]
) -> None:
    sheet = book.create_sheet(CANDIDATE_SHEET)
    widths = (5, 52, 11, 52, 11, 26, 32, 10, 14, 18, 18, 16, 28, 20, 20)
    _style_header(sheet, CANDIDATE_HEADERS, widths)
    edit = PatternFill("solid", fgColor="FFF6D6")
    for index, ranked in enumerate(chosen, 1):
        pair = ranked.pair
        left, right = rows[pair.left], rows[pair.right]
        money: object = (
            ranked.recovered_value if ranked.recovered_value is not None else "غير متاحة"
        )
        reason = REASONS_AR[pair.reason]
        values = (
            index,
            left.description,
            _shown_unit(left),
            right.description,
            _shown_unit(right),
            reason,
            "، ".join(FLAGS_AR[flag] for flag in pair.flags) or "لا يوجد فرق مذكور",
            ranked.projects,
            "نعم",
            money,
            STATUS_PROVISIONAL,
            None,
            None,
            pair.pair_id,
            fingerprint(left, right),
        )
        _write_text_row(sheet, index, values, 10)
        for column in (12, 13):
            sheet.cell(index + 1, column).fill = edit
        longest = max(len(left.description), len(right.description))
        sheet.row_dimensions[index + 1].height = max(34, 17 * (longest // 46 + 1))
    last = max(len(chosen) + 1, 2)
    choice = DataValidation(type="list", formula1='"' + ",".join(DECISIONS) + '"', allow_blank=True)
    choice.error = "اختر قيمة من القائمة"
    choice.showErrorMessage = True
    sheet.add_data_validation(choice)
    if chosen:
        choice.add(f"L2:L{len(chosen) + 1}")
    sheet.auto_filter.ref = f"A1:M{last}"
    for letter in ("N", "O"):
        sheet.column_dimensions[letter].hidden = True


def _write_spec_sheet(
    book: Workbook, title: str, rows: Mapping[str, SourceItem], chosen: Sequence[RankedPair]
) -> None:
    sheet = book.create_sheet(title)
    widths = (5, 52, 11, 52, 11, 26, 10, 14, 18, 20)
    _style_header(sheet, SPEC_HEADERS, widths)
    for index, ranked in enumerate(chosen, 1):
        pair = ranked.pair
        left, right = rows[pair.left], rows[pair.right]
        money: object = (
            ranked.recovered_value if ranked.recovered_value is not None else "غير متاحة"
        )
        values = (
            index,
            left.description,
            _shown_unit(left),
            right.description,
            _shown_unit(right),
            SPEC_REASONS_AR.get(pair.reason, pair.reason),
            ranked.projects,
            "نعم",
            money,
            pair.pair_id,
        )
        _write_text_row(sheet, index, values, 9)
    sheet.column_dimensions["J"].hidden = True


def _write_confirmed_sheet(
    book: Workbook, rows: Mapping[str, SourceItem], confirmed: Sequence[Pair]
) -> None:
    sheet = book.create_sheet(CONFIRMED_SHEET)
    widths = (5, 52, 11, 52, 11, 32, 10, 20)
    _style_header(sheet, CONFIRMED_HEADERS, widths)
    for index, pair in enumerate(confirmed, 1):
        left, right = rows[pair.left], rows[pair.right]
        values = (
            index,
            left.description,
            _shown_unit(left),
            right.description,
            _shown_unit(right),
            "النص والوحدة والمقاس متطابقة بعد التوحيد",
            len(left.projects | right.projects),
            pair.pair_id,
        )
        _write_text_row(sheet, index, values, None)
    sheet.column_dimensions["H"].hidden = True
