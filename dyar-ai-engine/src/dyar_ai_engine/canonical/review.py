"""Owner review workbook: a short ranked list of ambiguous matches, and the import of decisions."""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pandas as pd
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

from dyar_ai_engine.canonical.mapping import (
    MAPPING_VERSION,
    Decision,
    Pair,
    SourceItem,
    best_pairs,
)
from dyar_ai_engine.schema.values import Presence

SHEET = "مراجعة البنود"
META = "meta"
DECISIONS: dict[str, Decision] = {
    "نفس البند": "same",
    "اعتماد": "same",
    "بند مختلف": "different",
    "رفض": "different",
    "غير متأكد": "unsure",
    "تعديل": "unsure",
}
HEADERS = (
    "م",
    "الوصف الأول",
    "الوحدة الأولى",
    "الوصف الثاني",
    "الوحدة الثانية",
    "سبب الاقتراح",
    "ما يجب الانتباه إليه",
    "عدد المشاريع",
    "القيمة المتأثرة (تقريبية)",
    "القرار",
    "ملاحظات",
    "معرف",
    "بصمة",
)
WIDTHS = (5, 52, 11, 52, 11, 26, 32, 10, 18, 16, 28, 20, 20)
_DECISION_COL, _NOTE_COL, _ID_COL, _PRINT_COL = 10, 11, 12, 13
REASONS_AR = {
    "same_text_unit_not_stated": "نفس النص، والوحدة غير مذكورة في أحدهما",
    "same_words_different_order": "نفس الكلمات بترتيب مختلف",
    "same_words_different_affixes": "نفس الكلمات مع اختلاف أداة التعريف أو الواو",
    "synonyms": "كلمات مترادفة",
    "one_description_adds_detail": "أحد الوصفين يضيف تفاصيل",
    "similar_wording": "صياغة متقاربة",
    "similar_meaning_embedding_only": "معنى متقارب حسب النموذج فقط",
}
FLAGS_AR = {
    "unit_missing_on_one_side": "الوحدة ناقصة في أحدهما",
    "number_on_one_side": "مقاس أو رقم مذكور في أحدهما فقط",
    "material_on_one_side": "الخامة مذكورة في أحدهما فقط",
    "scope_on_one_side": "نطاق العمل مذكور في أحدهما فقط",
    "code_or_brand_on_one_side": "كود أو ماركة في أحدهما فقط",
    "location_or_object_on_one_side": "المكان أو العنصر مذكور في أحدهما فقط",
}


def line_values(
    contracted: pd.DataFrame,
    prices: pd.DataFrame,
    billed: dict[tuple[str, str], Decimal] | None = None,
) -> dict[str, Decimal]:
    """Largest quantity x rate seen in one project. Absent when either part is unknown.

    A billed quantity is used only when the contracted quantity is absent.
    """

    def _last(frame: pd.DataFrame, column: str) -> dict[tuple[str, str], Decimal]:
        found = frame[frame[f"{column}.presence"].astype(str) == str(Presence.PRESENT)]
        return {
            (str(row["anon_id"]), str(row["catalog_key"])): Decimal(str(row[f"{column}.value"]))
            for row in found.to_dict("records")
        }

    rates = _last(prices, "amount")
    quantities = _last(contracted, "quantity")
    values: dict[str, Decimal] = {}
    for (anon, key), quantity in quantities.items():
        rate = rates.get((anon, key))
        if rate is not None:
            values[key] = max(values.get(key, Decimal("0")), abs(quantity * rate))
    for (anon, key), quantity in (billed or {}).items():
        if (anon, key) in quantities:
            continue
        rate = rates.get((anon, key))
        if rate is not None:
            values[key] = max(values.get(key, Decimal("0")), abs(quantity * rate))
    return values


def review_pairs(
    items: Sequence[SourceItem],
    pairs: Sequence[Pair],
    values: dict[str, Decimal],
    *,
    limit: int = 60,
    real: set[str] | None = None,
) -> list[Pair]:
    """Open candidates. Real contracted or billed amounts come first, then frequency, then money."""
    rows = {item.catalog_key: item for item in items}
    candidates = [pair for pair in pairs if pair.relation == "candidate_review"]
    chosen = {
        pair.pair_id: pair
        for key, pair in best_pairs(items, candidates).items()
        if len(rows[key].projects) == 1
    }

    def _rank(pair: Pair) -> tuple[int, int, Decimal, float, str]:
        spread = rows[pair.left].projects | rows[pair.right].projects
        money = max(values.get(pair.left, Decimal("0")), values.get(pair.right, Decimal("0")))
        amount = 0 if real is None or pair.left in real or pair.right in real else 1
        return (amount, -len(spread), -money, -pair.lexical, pair.pair_id)

    return sorted(chosen.values(), key=_rank)[:limit]


def fingerprint(left: SourceItem, right: SourceItem) -> str:
    """Ties a decision to the exact wording the owner saw."""
    parts = sorted(f"{item.description}\0{item.unit}" for item in (left, right))
    return hashlib.sha256("\0\0".join(parts).encode()).hexdigest()[:16]


def _shown_unit(item: SourceItem) -> str:
    return item.unit if item.features.unit else "غير مذكورة"


def write_review_workbook(
    path: Path,
    items: Sequence[SourceItem],
    chosen: Sequence[Pair],
    values: dict[str, Decimal],
) -> Path:
    rows = {item.catalog_key: item for item in items}
    book = Workbook()
    guide = book.active
    guide.title = "تعليمات"
    guide.sheet_view.rightToLeft = True
    guide.column_dimensions["A"].width = 110
    for index, text in enumerate(
        (
            "مراجعة تطابق بنود المقايسات",
            (
                f"عدد الصفوف المطلوب مراجعتها: {len(chosen)}. "
                "الترتيب: البنود ذات كمية تعاقد أو كمية مفوترة أولاً، ثم عدد المشاريع، ثم القيمة."
            ),
            "اختر القرار من القائمة في عمود «القرار»: نفس البند، بند مختلف، غير متأكد.",
            "«نفس البند» تعني أن البندين يُسعّران ويُحصران كبند واحد: نفس العمل والخامة والوحدة.",
            "اترك الخانة فارغة إذا لم تراجع الصف. الصف الفارغ أو «غير متأكد» لا يغيّر شيئاً.",
            "لا تعدّل الوصف أو الأعمدة المخفية، لأن القرار مرتبط بالنص المعروض.",
            "ملف خاص: يحتوي على أوصاف وقيم من مشاريع الشركة. لا يُرسل خارجها.",
        ),
        1,
    ):
        cell = guide.cell(index, 1, text)
        cell.font = Font(bold=index == 1, size=16 if index == 1 else 12)
        cell.alignment = Alignment(horizontal="right", wrap_text=True, readingOrder=2)
    sheet = book.create_sheet(SHEET)
    sheet.sheet_view.rightToLeft = True
    sheet.freeze_panes = "A2"
    head = PatternFill("solid", fgColor="1F4E5F")
    edit = PatternFill("solid", fgColor="FFF6D6")
    thin = Side(style="thin", color="D0D0D0")
    for column, (title, width) in enumerate(zip(HEADERS, WIDTHS, strict=True), 1):
        cell = sheet.cell(1, column, title)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head
        cell.alignment = Alignment(
            horizontal="center", vertical="center", wrap_text=True, readingOrder=2
        )
        sheet.column_dimensions[cell.column_letter].width = width
    sheet.row_dimensions[1].height = 34
    for index, pair in enumerate(chosen, 1):
        left, right = rows[pair.left], rows[pair.right]
        money = max((values[key] for key in (pair.left, pair.right) if key in values), default=None)
        cells = (
            index,
            left.description,
            _shown_unit(left),
            right.description,
            _shown_unit(right),
            REASONS_AR[pair.reason],
            "، ".join(FLAGS_AR[flag] for flag in pair.flags) or "لا يوجد فرق مذكور",
            len(left.projects | right.projects),
            money if money is not None else "غير متاحة",
            None,
            None,
            pair.pair_id,
            fingerprint(left, right),
        )
        for column, value in enumerate(cells, 1):
            cell = sheet.cell(index + 1, column)
            cell.value = value
            if isinstance(value, str):
                cell.data_type = "s"
            wide = column in {2, 4, 6, 7, _NOTE_COL}
            cell.alignment = Alignment(
                horizontal="right" if wide else "center",
                vertical="center",
                wrap_text=True,
                readingOrder=2,
            )
            cell.border = Border(top=thin, bottom=thin, left=thin, right=thin)
            if column in {_DECISION_COL, _NOTE_COL}:
                cell.fill = edit
            if column == 9 and money is not None:
                cell.number_format = "#,##0"
        longest = max(len(left.description), len(right.description))
        sheet.row_dimensions[index + 1].height = max(34, 17 * (longest // 46 + 1))
    last = len(chosen) + 1
    choice = DataValidation(
        type="list", formula1='"' + ",".join(DECISIONS) + '"', allow_blank=True
    )
    choice.error = "اختر قيمة من القائمة"
    choice.showErrorMessage = True
    sheet.add_data_validation(choice)
    if chosen:
        choice.add(f"J2:J{last}")
    sheet.auto_filter.ref = f"A1:K{last}"
    for letter in ("L", "M"):
        sheet.column_dimensions[letter].hidden = True
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.print_title_rows = "1:1"
    meta = book.create_sheet(META)
    meta.sheet_state = "hidden"
    meta.append(["mapping_version", MAPPING_VERSION])
    book.active = 1
    guide.sheet_view.tabSelected = False
    path.parent.mkdir(parents=True, exist_ok=True)
    book.save(path)
    return path


def import_decisions(
    path: Path, items: Sequence[SourceItem], pairs: Sequence[Pair]
) -> dict[str, object]:
    """Read a completed workbook. Any row that no longer matches the data is an error."""
    rows = {item.catalog_key: item for item in items}
    known = {pair.pair_id: pair for pair in pairs if pair.relation == "candidate_review"}
    book = load_workbook(path, data_only=True)
    if SHEET not in book.sheetnames or META not in book.sheetnames:
        raise ValueError("not a canonical review workbook")
    if book[META]["B1"].value != MAPPING_VERSION:
        raise ValueError("workbook was made for another mapping version")
    sheet = book[SHEET]
    if tuple(sheet.cell(1, column).value for column in range(1, len(HEADERS) + 1)) != HEADERS:
        raise ValueError("workbook columns were changed")
    decided: dict[str, dict[str, object]] = {}
    blank = 0
    for row in range(2, sheet.max_row + 1):
        identifier = sheet.cell(row, _ID_COL).value
        if identifier is None:
            continue
        raw = str(sheet.cell(row, _DECISION_COL).value or "").strip()
        if not raw:
            blank += 1
            continue
        if raw not in DECISIONS:
            raise ValueError(f"row {row}: unknown decision")
        pair = known.get(str(identifier))
        if pair is None:
            raise ValueError(f"row {row}: pair is not an open candidate any more")
        shown = (
            SourceItem("", str(sheet.cell(row, 2).value or ""), rows[pair.left].unit, frozenset()),
            SourceItem("", str(sheet.cell(row, 4).value or ""), rows[pair.right].unit, frozenset()),
        )
        expected = fingerprint(rows[pair.left], rows[pair.right])
        if sheet.cell(row, _PRINT_COL).value != expected or fingerprint(*shown) != expected:
            raise ValueError(f"row {row}: description changed since the workbook was made")
        if pair.pair_id in decided:
            raise ValueError(f"row {row}: pair appears twice")
        decided[pair.pair_id] = {
            "decision": DECISIONS[raw],
            "note": str(sheet.cell(row, _NOTE_COL).value or ""),
            "fingerprint": expected,
        }
    return {
        "mapping_version": MAPPING_VERSION,
        "imported_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "left_blank": blank,
        "decisions": decided,
    }


def load_decisions(path: Path) -> dict[str, Decision]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("mapping_version") != MAPPING_VERSION:
        raise ValueError("decisions were made for another mapping version")
    return {key: row["decision"] for key, row in payload["decisions"].items()}


def resolve_approvals(
    pairs: Sequence[Pair], decisions: dict[str, Decision]
) -> tuple[list[tuple[str, str]], list[str]]:
    """Approved pairs, and those refused because they would also join two different items.

    A = B and B = C must not silently merge A and C when A and C state different specifications.
    """
    barred = {
        frozenset((pair.left, pair.right))
        for pair in pairs
        if pair.relation == "distinct_specification" or decisions.get(pair.pair_id) == "different"
    }
    groups: dict[str, set[str]] = defaultdict(set)

    def _group(key: str) -> set[str]:
        if not groups[key]:
            groups[key] = {key}
        return groups[key]

    def _join(left: str, right: str) -> bool:
        a, b = _group(left), _group(right)
        if a is b:
            return True
        if any(frozenset((x, y)) in barred for x in a for y in b):
            return False
        a |= b
        for key in b:
            groups[key] = a
        return True

    for pair in pairs:
        if pair.relation == "confirmed_equivalent":
            _join(pair.left, pair.right)
    approved, refused = [], []
    for pair in sorted(pairs, key=lambda row: (-row.lexical, row.pair_id)):
        if pair.relation != "candidate_review" or decisions.get(pair.pair_id) != "same":
            continue
        if _join(pair.left, pair.right):
            approved.append((pair.left, pair.right))
        else:
            refused.append(pair.pair_id)
    return approved, refused

