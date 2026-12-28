"""Arabic/English text folding for headers and BOQ descriptions."""

from __future__ import annotations

import re
import unicodedata

_TATWEEL = "\u0640"
_HARAKAT = re.compile(r"[\u064b-\u065f\u0670]")
_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_SPACE = re.compile(r"\s+")


def fold_alef(text: str) -> str:
    return text.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ة", "ه")


def strip_tatweel(text: str) -> str:
    return (text or "").replace(_TATWEEL, "")


def normalize_header(text: str) -> str:
    value = unicodedata.normalize("NFC", text or "")
    value = strip_tatweel(value)
    value = _HARAKAT.sub("", value)
    value = fold_alef(value)
    value = value.translate(_ARABIC_DIGITS)
    value = _SPACE.sub(" ", value).strip().casefold()
    return value


def normalize_visible(text: str) -> str:
    value = unicodedata.normalize("NFC", text or "")
    value = strip_tatweel(value)
    value = _HARAKAT.sub("", value)
    value = fold_alef(value)
    value = value.translate(_ARABIC_DIGITS)
    latin = []
    for char in value:
        latin.append(char.lower() if char.isascii() else char)
    return _SPACE.sub(" ", "".join(latin)).strip()
