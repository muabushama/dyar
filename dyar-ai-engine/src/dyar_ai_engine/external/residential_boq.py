"""Normalize the Zonguldak residential BOQ workbook (Zenodo 17952418, CC BY 4.0).

One building. The workbook carries two takeoffs of several works: a detailed sheet per
trade and the site summary sheet ``Kalfa``. Both are kept and tagged with ``takeoff_set``
so that nobody adds them together. Subcontractor names in the source are not copied.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any

import openpyxl

from dyar_ai_engine.external.records import decimal_text

SOURCE_ID = "zenodo-17952418"
PROJECT_ID = "zonguldak-residential-01"
LICENSE = "CC-BY-4.0"
DOI = "10.5281/zenodo.17952418"


@dataclass(frozen=True)
class Work:
    """One work description. Arabic text is our own unreviewed translation."""

    tr: str
    en: str
    ar: str
    unit: str
    unit_raw: str | None
    family: str
    scope: str


WORKS: dict[str, Work] = {
    "concrete": Work("Beton", "Concrete", "خرسانة", "m3", "m3", "other", "structure"),
    "rebar": Work("Demir", "Reinforcement steel", "حديد تسليح", "kg", None, "other", "structure"),
    "formwork": Work("Kalıp", "Formwork", "شدات خشبية", "m2", None, "other", "structure"),
    "brick": Work("Tuğla", "Brick masonry wall", "مباني طوب", "m2", None, "masonry", "masonry"),
    "brick_count": Work(
        "Tuğla adedi", "Brick count", "عدد الطوب", "pcs", "ad", "masonry", "masonry"
    ),
    "facade": Work(
        "Mantolama / dış cephe",
        "External thermal insulation and facade finish",
        "عزل حراري وتشطيب واجهات",
        "m2",
        "m²",
        "other",
        "envelope",
    ),
    "external_plaster": Work(
        "Dış cephe mantolama ve sıva",
        "External insulation and plaster",
        "عزل وبياض واجهات خارجية",
        "m2",
        None,
        "plaster",
        "envelope",
    ),
    "eaves": Work(
        "Saçak / balkon tavanı",
        "Eaves and balcony soffit",
        "رفرف وسقف بلكونات",
        "m2",
        None,
        "plaster",
        "envelope",
    ),
    "ceramic": Work(
        "Seramik", "Ceramic tiling", "سيراميك", "m2", None, "ceramic_tile", "finishing"
    ),
    "wall_floor_tile": Work(
        "Fayans", "Wall and floor tiling", "سيراميك حوائط وأرضيات", "m2", None, "ceramic_tile",
        "finishing",
    ),
    "laminate": Work(
        "Laminat", "Laminate flooring", "أرضيات باركيه HDF", "m2", None, "parquet", "finishing"
    ),
    "skirting": Work("Süpürgelik", "Skirting", "وزر", "lm", None, "skirting", "finishing"),
    "screed": Work(
        "Şap", "Cement screed", "لياسة أسمنتية للأرضيات", "m2", None, "other", "finishing"
    ),
    "rough_plaster": Work(
        "Karasıva", "Cement (base coat) plaster", "محارة أسمنتية", "m2", None, "plaster",
        "finishing",
    ),
    "gypsum_plaster": Work(
        "Alçı sıva", "Gypsum plaster", "بياض جبس", "m2", None, "plaster", "finishing"
    ),
    "internal_plaster": Work(
        "İç sıva", "Internal plaster", "محارة داخلية", "m2", None, "plaster", "finishing"
    ),
    "satin_paint": Work(
        "Saten alçı ve boya", "Satin gypsum skim and paint", "معجون جبسي ودهان", "m2", None,
        "paint", "finishing",
    ),
    "room_floor": Work("Taban", "Room floor area", "مساحة أرضية الغرفة", "m2", None, "other",
                       "room_measure"),
    "room_wall": Work("Duvar", "Room net wall area", "صافي مساحة حوائط الغرفة", "m2", None,
                      "other", "room_measure"),
}  # fmt: skip

_LEVELS = {
    "temel": "foundation", "2. bodrum": "basement_2", "1. bodrum": "basement_1",
    "zemin": "ground", "1": "floor_1", "2": "floor_2", "3": "floor_3",
    "1. kat": "floor_1", "2. kat": "floor_2", "3. kat": "floor_3",
    "1. normal": "floor_1", "2. normal": "floor_2", "3. normal": "floor_3",
    "asansör": "lift_tower",
}  # fmt: skip

ROOMS = {
    "Yatak Odası 1": ("bedroom", "Bedroom 1", "غرفة نوم 1"),
    "Yatak Odası 2": ("bedroom", "Bedroom 2", "غرفة نوم 2"),
    "Salon": ("living", "Living room", "صالة"),
    "Mutfak": ("kitchen", "Kitchen", "مطبخ"),
    "Banyo": ("bathroom", "Bathroom", "حمام"),
    "Koridor": ("corridor", "Corridor", "طرقة"),
    "Kat Başı": ("stair_hall", "Floor landing", "بسطة السلم"),
    "Toplam": ("shop", "Shop", "محل"),
}

_NUMBER = r"\d+(?:\.\d+)?"
_TAKEOFF = re.compile(
    rf"^=(?:(?P<ceiling>{_NUMBER})\+)?\((?P<segments>{_NUMBER}(?:\+{_NUMBER})*)\)"
    rf"\*(?P<height>{_NUMBER})(?P<extra>\+{_NUMBER}\*{_NUMBER})?"
    rf"-\((?P<openings>[\d.*+]+)\)$"
)


def parse_wall_takeoff(formula: object) -> dict[str, Any] | None:
    """Split ``=(a+b)*H-(w*h+n*w*h)`` into segments, height and openings.

    Returns ``None`` for any other shape rather than guessing its meaning.
    """
    if not isinstance(formula, str):
        return None
    match = _TAKEOFF.match(formula.replace(" ", ""))
    if match is None:
        return None
    openings = []
    for term in match["openings"].split("+"):
        factors = [Decimal(part) for part in term.split("*")]
        if len(factors) == 2:
            count, (width, height) = Decimal(1), factors
        elif len(factors) == 3 and factors[0] == factors[0].to_integral_value():
            count, width, height = factors
        else:
            return None
        openings.append({"count": int(count), "width_m": str(width), "height_m": str(height)})
    extra = match["extra"]
    return {
        "ceiling_m2": match["ceiling"],
        "segments_m": match["segments"].split("+"),
        "height_m": match["height"],
        "extra_area_terms": [extra[1:]] if extra else [],
        "openings": openings,
    }


class _Book:
    def __init__(self, path: Path) -> None:
        self._values = openpyxl.load_workbook(path, data_only=True)
        self._formulas = openpyxl.load_workbook(path)
        self.items: list[dict[str, Any]] = []

    def value(self, sheet: str, cell: str) -> object:
        return self._values[sheet][cell].value

    def formula(self, sheet: str, cell: str) -> str | None:
        raw = self._formulas[sheet][cell].value
        return raw if isinstance(raw, str) and raw.startswith("=") else None

    def add(
        self,
        work: str,
        sheet: str,
        cell: str,
        *,
        level: str,
        zone: str,
        role: str,
        takeoff_set: str,
        detail: str = "",
        note: str = "",
    ) -> None:
        raw = self.value(sheet, cell)
        if not isinstance(raw, int | float):
            return
        quantity = decimal_text(raw)
        if role == "line" and quantity == "0":
            return
        spec = WORKS[work]
        formula = self.formula(sheet, cell)
        self.items.append(
            {
                "item_id": f"{SOURCE_ID}:{sheet}!{cell}",
                "source_id": SOURCE_ID,
                "project_id": PROJECT_ID,
                "domain": "residential_new_build",
                "country": "TR",
                "work_key": work,
                "work_scope": spec.scope,
                "description_source": spec.tr,
                "description_source_lang": "tr",
                "description_en": " ".join(x for x in (spec.en, detail) if x),
                "description_ar": spec.ar,
                "translation_status": "derived",
                "engine_family": spec.family,
                "engine_family_status": "provisional",
                "level": level,
                "zone": zone,
                "detail": detail,
                "unit_raw": spec.unit_raw,
                "unit": spec.unit,
                "unit_status": "actual" if spec.unit_raw else "provisional",
                "quantity": quantity,
                "quantity_status": "actual",
                "quantity_origin": "source_formula" if formula else "source_typed_value",
                "row_role": role,
                "takeoff_set": takeoff_set,
                "source_sheet": sheet,
                "source_cell": cell,
                "source_formula": formula,
                "note": note,
                "period": "2022",
                "license": LICENSE,
                "attribution_doi": DOI,
            }
        )


def normalize_residential_boq(path: Path) -> dict[str, list[dict[str, Any]]]:
    book = _Book(Path(path))
    _concrete(book)
    _rebar(book)
    _masonry(book)
    _facade(book)
    rooms = _interior(book)
    rooms += _site_summary(book)
    return {"items": book.items, "rooms": rooms, "purchases": _purchases(book)}


def _level(label: object) -> str:
    key = str(label).strip().replace("İ", "i").casefold()
    return _LEVELS[key]


def _concrete(book: _Book) -> None:
    sheet = "Beton"
    for row in range(2, 10):
        level = _level(book.value(sheet, f"A{row}"))
        for column, detail in zip(
            "DGJMP", ("slab", "column", "beam", "shear wall", "stair"), strict=True
        ):
            element = "foundation raft" if level == "foundation" else detail
            book.add("concrete", sheet, f"{column}{row}", level=level, zone="whole_floor",
                     role="line", takeoff_set="detailed", detail=element)  # fmt: skip
        book.add("concrete", sheet, f"R{row}", level=level, zone="whole_floor",
                 role="subtotal", takeoff_set="detailed")  # fmt: skip
    book.add("concrete", sheet, "R10", level="building", zone="building", role="total",
             takeoff_set="detailed")  # fmt: skip


def _rebar(book: _Book) -> None:
    sheet = "Demir"
    elements = {"döşeme": "slab", "kiriş": "beam", "kolon": "column"}
    for row in range(2, 28):
        label = str(book.value(sheet, f"A{row}")).strip()
        words = label.rsplit(" ", 1)
        if label == "TOPLAM":
            level, element, role = "building", "", "total"
        elif label == "Temel":
            level, element, role = "foundation", "foundation raft", "line"
        elif words[1] == "Toplam":
            level, element, role = _level(words[0]), "", "subtotal"
        else:
            level, element, role = _level(words[0]), elements[words[1].casefold()], "line"
        for column, diameter in zip("BCDEF", (8, 10, 12, 14, 16), strict=True):
            book.add("rebar", sheet, f"{column}{row}", level=level, zone="whole_floor", role=role,
                     takeoff_set="detailed",
                     detail=" ".join(x for x in (element, f"Ø{diameter} mm") if x),
                     note="README gives the weight unit as typically kg")  # fmt: skip


_BRICK_ZONES = (
    ("B", "C", "front facade", 135, "flat"),
    ("D", "E", "Zonguldak facade", 135, "flat"),
    ("F", "G", "Kozlu facade", 135, "flat"),
    ("H", "I", "rear facade", 135, "flat"),
    ("J", "K", "balcony", 135, "upright"),
    ("L", "M", "internal partitions", 85, "upright"),
    ("N", "O", "internal partitions", 135, "upright"),
    ("P", "Q", "internal partitions", 135, "flat"),
    ("R", "S", "lift tower", 135, "flat"),
    ("T", "U", "lift door sides", 135, "flat"),
    ("V", "W", "stair gap", 85, "upright"),
)


def _masonry(book: _Book) -> None:
    sheet = "Tuğla"
    for row in range(4, 11):
        total = row == 10
        level = "building" if total else _level(book.value(sheet, f"A{row}"))
        for area, count, zone, width, laying in _BRICK_ZONES:
            detail = f"{width} mm, {laying}"
            for work, column in (("brick", area), ("brick_count", count)):
                book.add(work, sheet, f"{column}{row}", level=level, zone=zone,
                         role="total" if total else "line", takeoff_set="detailed",
                         detail=detail)  # fmt: skip


def _facade(book: _Book) -> None:
    sheet = "Dış Cephe"
    for row in range(3, 10):
        total = row == 9
        level = "building" if total else _level(book.value(sheet, f"A{row}"))
        role = "total" if total else "line"
        for zone, gross, opening in (
            ("front facade", "D", "E"),
            ("Zonguldak facade", "G", "H"),
            ("Kozlu facade", "J", "K"),
            ("rear facade", "M", "N"),
        ):
            for column, detail in ((gross, "gross area"), (opening, "openings to deduct")):
                book.add("facade", sheet, f"{column}{row}", level=level, zone=zone,
                         role=role if detail == "gross area" else "deduction",
                         takeoff_set="detailed", detail=detail)  # fmt: skip
        book.add("facade", sheet, f"Q{row}", level=level, zone="all facades",
                 role="total" if total else "subtotal", takeoff_set="detailed",
                 detail="net area")  # fmt: skip


def _room(
    book: _Book,
    *,
    sheet: str,
    label: str,
    unit_zone: str,
    wall_cell: str,
    floor_cell: str | None,
    takeoff_set: str,
    measure: str,
) -> dict[str, Any]:
    kind, english, arabic = ROOMS[label]
    formula = book.formula(sheet, wall_cell)
    parsed = parse_wall_takeoff(formula)
    return {
        "room_id": f"{SOURCE_ID}:{sheet}!{wall_cell}",
        "source_id": SOURCE_ID,
        "project_id": PROJECT_ID,
        "unit_zone": unit_zone,
        "room_label_source": label,
        "room_label_en": english,
        "room_label_ar": arabic,
        "room_type": kind,
        "takeoff_set": takeoff_set,
        "measure": measure,
        "floor_area_m2": decimal_text(book.value(sheet, floor_cell)) if floor_cell else None,
        "published_area_m2": decimal_text(book.value(sheet, wall_cell)),
        "ceiling_term_m2": parsed["ceiling_m2"] if parsed else None,
        "wall_segments_m": "+".join(parsed["segments_m"]) if parsed else None,
        "height_m": parsed["height_m"] if parsed else None,
        "extra_area_terms": "+".join(parsed["extra_area_terms"]) if parsed else None,
        "openings": ";".join(
            f"{item['count']}x{item['width_m']}x{item['height_m']}" for item in parsed["openings"]
        )
        if parsed
        else None,
        "takeoff_status": "actual" if parsed else "unresolved",
        "source_formula": formula,
        "repeat_note": "same layout on five floors; one surveyed layout, not five samples",
        "license": LICENSE,
    }


def _interior(book: _Book) -> list[dict[str, Any]]:
    sheet = "İç metrajlar"
    rooms = []
    cells = [(3, "A", "B", "C", "common_area"), (3, "D", "E", "F", "shop")]
    cells += [(row, "A", "B", "C", "flat_zonguldak") for row in range(5, 11)]
    cells += [(row, "D", "E", "F", "flat_kozlu") for row in range(5, 11)]
    for row, name, floor, wall, zone in cells:
        label = str(book.value(sheet, f"{name}{row}")).strip()
        detail = ROOMS[label][1]
        for work, column in (("room_floor", floor), ("room_wall", wall)):
            book.add(work, sheet, f"{column}{row}", level="typical", zone=zone,
                     role="room_measure", takeoff_set="detailed", detail=detail)  # fmt: skip
        rooms.append(
            _room(book, sheet=sheet, label=label, unit_zone=zone, wall_cell=f"{wall}{row}",
                  floor_cell=f"{floor}{row}", takeoff_set="detailed", measure="walls_net")
        )  # fmt: skip
    works = zip("BCDEF", ("ceramic", "laminate", "screed", "rough_plaster", "gypsum_plaster"),
                strict=True)  # fmt: skip
    zones = {15: "flats", 16: "balconies", 17: "common_area", 18: "shop", 19: "building"}
    for column, work in works:
        for row, zone in zones.items():
            book.add(work, sheet, f"{column}{row}", level="building", zone=zone,
                     role="total" if row == 19 else "line", takeoff_set="detailed")  # fmt: skip
    return rooms


def _site_summary(book: _Book) -> list[dict[str, Any]]:
    sheet, tag = "Kalfa", "site_summary"

    def add(work: str, cell: str, zone: str, role: str = "line", **extra: str) -> None:
        book.add(work, sheet, cell, level=extra.pop("level", "building"), zone=zone, role=role,
                 takeoff_set=tag, **extra)  # fmt: skip

    for row, level in ((3, "foundation"), (4, "basement_2"), (5, "typical"), (6, "floor_3")):
        add("formwork", f"C{row}", "slab", level=level, detail="slab",
            note="'typical' is one intermediate floor" if level == "typical" else "")  # fmt: skip
        add("formwork", f"D{row}", "shear wall", level=level, detail="shear wall")
    for row, zone in ((4, "front facade"), (5, "Zonguldak facade"), (6, "Kozlu facade"),
                      (7, "rear facade")):  # fmt: skip
        add("external_plaster", f"T{row}", zone)
    add("external_plaster", "T8", "all facades", "total")
    add("eaves", "N8", "eaves", detail="eaves")
    add("eaves", "P8", "balconies", detail="balcony soffit")
    add("internal_plaster", "N16", "flat_zonguldak", "room_measure", level="typical",
        detail="one flat, walls and ceilings")  # fmt: skip
    add("internal_plaster", "O16", "flat_kozlu", "room_measure", level="typical",
        detail="one flat, walls and ceilings")  # fmt: skip
    add("internal_plaster", "Q16", "stairwell", detail="stairwell")
    add("internal_plaster", "R10", "shop", detail="shop")
    add("internal_plaster", "R12", "plant room", detail="plant room")
    add("internal_plaster", "N17", "building", "total")
    add("laminate", "Q40", "flats", note="typed 497; (50+49) x 5 floors gives 495")
    add("skirting", "Q41", "flats", note="typed 166; 33.95 x 5 floors gives 169.75")
    add("brick", "I54", "flats")
    add("brick", "I55", "entrance level")
    add("brick", "I56", "lift shaft")
    add("brick", "I57", "building", "total")
    add("wall_floor_tile", "H69", "shop")
    add("wall_floor_tile", "H70", "flat_zonguldak", note="five flats")
    add("wall_floor_tile", "H71", "flat_kozlu", note="five flats")
    add("wall_floor_tile", "H72", "lift surround")
    add("wall_floor_tile", "I72", "flats", "subtotal", note="excludes shop and lift surround")
    add("satin_paint", "C89", "flat_zonguldak", "room_measure", level="typical",
        detail="one flat, walls and ceilings")  # fmt: skip
    add("satin_paint", "D89", "flat_kozlu", "room_measure", level="typical",
        detail="one flat, walls and ceilings")  # fmt: skip
    add("satin_paint", "F89", "stairwell")
    add("satin_paint", "C90", "building", "total",
        note="typed value; (261+261) x 5 + 260 gives 2870")  # fmt: skip

    labels = ("Salon", "Yatak Odası 1", "Yatak Odası 2", "Mutfak", "Koridor", "Banyo")
    rooms = []
    for offset, label in enumerate(labels):
        for column, zone in (("C", "flat_zonguldak"), ("D", "flat_kozlu")):
            rooms.append(
                _room(book, sheet=sheet, label=label, unit_zone=zone,
                      wall_cell=f"{column}{83 + offset}", floor_cell=None, takeoff_set=tag,
                      measure="walls_net_plus_ceiling")
            )  # fmt: skip
    return rooms


def _purchases(book: _Book) -> list[dict[str, Any]]:
    """Brick deliveries. TRY at the delivery date; never converted to EGP."""
    sheet = "Tuğla"
    rows = []
    for row in range(13, 22):
        quantity = book.value(sheet, f"C{row}")
        price = book.value(sheet, f"F{row}")
        rows.append(
            {
                "purchase_id": f"{SOURCE_ID}:{sheet}!{row}",
                "project_id": PROJECT_ID,
                "description_en": "Hollow clay brick delivery",
                "delivery_date": book.value(sheet, f"A{row}").date().isoformat(),
                "pallets": decimal_text(book.value(sheet, f"B{row}")),
                "quantity": decimal_text(quantity),
                "unit": "pcs",
                "unit_price": decimal_text(price),
                "amount": decimal_text(book.value(sheet, f"G{row}")),
                "currency": "TRY",
                "label_status": "actual",
                "egyptian_price": None,
                "license": LICENSE,
            }
        )
    return rows
