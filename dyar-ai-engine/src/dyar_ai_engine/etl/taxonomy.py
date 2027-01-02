"""Arabic/English interior-finishing BOQ taxonomy. Deterministic; not learned."""

from __future__ import annotations

import hashlib
import re
import unicodedata

from dyar_ai_engine.etl.textnorm import normalize_visible, strip_tatweel

# Longer phrases first. Ceramic and porcelain stay distinct. Spec size is separate.
_FAMILY_SYNONYMS: tuple[tuple[str, str], ...] = (
    ("porcelain tile", "porcelain_tile"),
    ("porcelain", "porcelain_tile"),
    ("بورسليين", "porcelain_tile"),
    ("بورسلان", "porcelain_tile"),
    ("بورسلين", "porcelain_tile"),
    ("ceramic tile", "ceramic_tile"),
    ("ceramic", "ceramic_tile"),
    ("سيراميك", "ceramic_tile"),
    ("marble", "marble"),
    ("رخام", "marble"),
    ("parquet", "parquet"),
    ("باركيه", "parquet"),
    ("hdf", "parquet"),
    ("gypsum ceiling", "gypsum_ceiling"),
    ("gypsum", "gypsum_ceiling"),
    ("جبس", "gypsum_ceiling"),
    ("plastic paint", "paint_plastic"),
    ("oil paint", "paint_oil"),
    ("دهان بلاستيك", "paint_plastic"),
    ("دهان زيتي", "paint_oil"),
    ("wall paint", "paint"),
    ("paint", "paint"),
    ("دهان", "paint"),
    ("plaster", "plaster"),
    ("محارة", "plaster"),
    ("skirting", "skirting"),
    ("وزرة", "skirting"),
    ("waterproof", "waterproofing"),
    ("عزل", "waterproofing"),
    ("wallpaper", "wallpaper"),
    ("ورق حائط", "wallpaper"),
    ("sanitary", "sanitary"),
    ("صحي", "sanitary"),
    ("بانيو", "sanitary"),
    ("جاكوزي", "sanitary"),
    ("شاور", "sanitary"),
    ("سيكوريت", "sanitary"),
    ("kitchen", "kitchen"),
    ("مطبخ", "kitchen"),
    ("door", "door"),
    ("باب", "door"),
    ("window", "window"),
    ("شباك", "window"),
    ("الوميتال", "window"),
    ("شاتر", "window"),
    ("opening", "opening"),
    ("فتحة", "opening"),
    ("electrical", "electrical"),
    ("كهرباء", "electrical"),
    ("كابل", "electrical"),
    ("بريزه", "electrical"),
    ("مفتاح فرعي", "electrical"),
    ("كشاف", "electrical"),
    ("تكييف", "electrical"),
    ("lighting", "lighting"),
    ("اضاءة", "lighting"),
    ("إضاءة", "lighting"),
    ("plumbing", "plumbing"),
    ("سباكة", "plumbing"),
    ("cladding", "cladding"),
    ("تجاليد", "cladding"),
    ("gypsum board", "gypsum_board"),
    ("جبس بورد", "gypsum_board"),
    ("اسقف بلانكو", "gypsum_ceiling"),
    ("بلانكو", "gypsum_ceiling"),
    ("وزرات", "skirting"),
    ("وزر", "skirting"),
    ("بوليسترين", "waterproofing"),
    ("عازل", "waterproofing"),
    ("مباني", "masonry"),
    ("تكسير", "masonry"),
    ("انترلوك", "paving"),
    ("اسقف معلقه", "gypsum_ceiling"),
    ("أسقف معلقة", "gypsum_ceiling"),
    ("سقف معلق", "gypsum_ceiling"),
    ("الواح جداريه", "cladding"),
    ("ألواح جدارية", "cladding"),
    ("واجهات معلقه", "cladding"),
    ("واجهات معلقة", "cladding"),
    ("بلاط", "ceramic_tile"),
)

_EXTRA_SYNONYMS: list[tuple[str, str]] = []

_SPEC_RE = re.compile(r"(\d+)\s*[x×*]\s*(\d+)", re.IGNORECASE)

_UNIT_MAP: dict[str, str] = {
    "m2": "m2",
    "m²": "m2",
    "sqm": "m2",
    "sq.m": "m2",
    "متر مربع": "m2",
    "م2": "m2",
    "م٢": "m2",
    "lm": "lm",
    "m.t": "lm",
    "م.ط": "lm",
    "م ط": "lm",
    "مط": "lm",
    "متر طولي": "lm",
    "m3": "m3",
    "م3": "m3",
    "pcs": "pcs",
    "pc": "pcs",
    "no": "pcs",
    "عدد": "pcs",
    "قطعة": "pcs",
    "م": "lm",
    "طن": "ton",
    "كغ": "kg",
    "كيلو": "kg",
}


def fold_alef(text: str) -> str:
    return text.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")


def normalize_description(text: str) -> str:
    return normalize_visible(strip_tatweel(text or ""))


def normalize_unit(unit: str) -> str:
    raw = unicodedata.normalize("NFC", unit or "").strip()
    key = fold_alef(raw).casefold().replace(" ", "")
    compact = key.replace("²", "2")
    return _UNIT_MAP.get(raw, _UNIT_MAP.get(compact, _UNIT_MAP.get(key, compact or "unknown")))


def extract_spec(description: str) -> str:
    match = _SPEC_RE.search(description or "")
    if not match:
        return ""
    return f"{match.group(1)}x{match.group(2)}"


def set_extra_synonyms(pairs: list[tuple[str, str]]) -> None:
    """Runtime synonyms from licensed external catalogs. Empty until ingest."""
    global _EXTRA_SYNONYMS
    _EXTRA_SYNONYMS = [(str(phrase), str(family)) for phrase, family in pairs]


def load_extra_synonyms(path) -> int:
    import json
    from pathlib import Path

    file = Path(path)
    if not file.is_file():
        set_extra_synonyms([])
        return 0
    payload = json.loads(file.read_text(encoding="utf-8"))
    pairs = [
        (row["phrase"], row["family"])
        for row in payload
        if row.get("phrase") and row.get("family")
    ]
    set_extra_synonyms(pairs)
    return len(pairs)


def classify_family(description: str) -> str:
    hay = normalize_description(description)
    for phrase, family in (*_FAMILY_SYNONYMS, *_EXTRA_SYNONYMS):
        if normalize_description(phrase) in hay:
            return family
    return "other"


def catalog_key(
    family: str,
    spec: str,
    unit: str,
    description_normalized: str | None = None,
) -> str:
    base = f"{family}|{spec or 'nospec'}|{unit}"
    if not description_normalized:
        return base
    digest = hashlib.sha256(description_normalized.encode("utf-8")).hexdigest()[:12]
    return f"{base}|d:{digest}"
