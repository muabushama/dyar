"""Documented, pure text normalization and attribute extraction for BOQ items.

Rules, in order: NFKC and the existing visible-text folding (tatweel, harakat, alef forms,
taa marbuta, Arabic digits); ى/ئ to ي, ؤ to و, hamza dropped, Persian kaf/yaa; `x`, `×`, `*`
between numbers become one size token; trailing zeros dropped from decimals; square, cubic and
linear metre spellings unified; `+` read as "and"; other punctuation outside numbers dropped;
a free-standing و joined to the next word; known spellings replaced from `lexicon.SPELLING`.

Numbers, `%` and every word are kept. Word order is kept.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache

from dyar_ai_engine.canonical import lexicon
from dyar_ai_engine.etl.taxonomy import normalize_unit
from dyar_ai_engine.etl.textnorm import normalize_visible

NORMALIZATION_VERSION = "1.0.0"

_LETTERS = str.maketrans({"ى": "ي", "ئ": "ي", "ؤ": "و", "ء": None, "ک": "ك", "ی": "ي", "گ": "ك"})
_SIZE = re.compile(r"(?<=\d)\s*[x×*]\s*(?=\d)", re.IGNORECASE)
_LINEAR = re.compile(r"(?<!\w)(?:م\s?\.\s?ط|متر طولي)(?!\w)")
_SQUARE = re.compile(r"(?<!\w)متر مربع(?!\w)")
_CUBIC = re.compile(r"(?<!\w)متر مكعب(?!\w)")
_TOKEN = re.compile(
    r"(?<![^\W\d_])[مm][23](?!\d)|\d+(?:[.,/x\-]\d+)*|[^\W\d_]+|%",
)
_PREFIXES = ("وال", "بال", "فال", "كال", "لل", "ال", "و", "ب", "ل")
_SPELLING = {variant: word for word, row in lexicon.SPELLING.items() for variant in row}
_SYNONYM = {variant: word for word, row in lexicon.SYNONYMS.items() for variant in row}
_KNOWN = frozenset(_SYNONYM) | frozenset(lexicon.SYNONYMS)


def fold_letters(text: str) -> str:
    value = "".join(ch for ch in text if unicodedata.category(ch) != "Cf")
    value = normalize_visible(unicodedata.normalize("NFKC", value))
    return value.replace("٫", ".").replace("٬", "").translate(_LETTERS)


def _respell(token: str) -> str:
    if token in _SPELLING:
        return _SPELLING[token]
    for prefix in _PREFIXES:
        rest = token[len(prefix) :]
        if token.startswith(prefix) and rest in _SPELLING:
            return prefix + _SPELLING[rest]
    return token


def _number(token: str) -> str:
    def _trim(match: re.Match[str]) -> str:
        return match.group(0).rstrip("0").rstrip(".")

    return re.sub(r"\d+\.\d+", _trim, token)


@lru_cache(maxsize=20000)
def tokens(text: str) -> tuple[str, ...]:
    value = fold_letters(text or "")
    value = _SIZE.sub("x", value)
    value = _LINEAR.sub(" مط ", value)
    value = _SQUARE.sub(" م2 ", value)
    value = _CUBIC.sub(" م3 ", value)
    value = value.replace("+", " و ").replace("&", " و ")
    out: list[str] = []
    joined = ""
    for raw in _TOKEN.findall(value):
        if raw == "و":
            joined = "و"
            continue
        if raw[0].isdigit():
            token = _number(raw)
        elif raw in {"m2", "m3"}:
            token = "م" + raw[1]
        else:
            token = _respell(raw)
        out.append(joined + token if joined and not token[0].isdigit() else token)
        joined = ""
    return tuple(out)


def normalize_item_text(text: str) -> str:
    return " ".join(tokens(text))


def unit_class(unit: str | None) -> str:
    """Canonical unit, or "" when the source row states none."""
    folded = normalize_unit(str(unit or ""))
    if folded in lexicon.MISSING_UNITS:
        return ""
    compact = folded.replace(".", "")
    return lexicon.UNIT_ALIASES.get(compact, folded)


def stem(token: str) -> str:
    """Drop one attached conjunction/preposition/article. Used for similarity, never identity.

    A lexicon word is kept whole, so the first letter of لوحه or وزره is not read as a prefix.
    """
    if token in _KNOWN:
        return token
    for prefix in _PREFIXES:
        if token.startswith(prefix) and token[len(prefix) :] in _KNOWN:
            return token[len(prefix) :]
    for prefix in _PREFIXES:
        if token.startswith(prefix) and len(token) - len(prefix) >= 3:
            return token[len(prefix) :]
    return token


def _forms(token: str) -> tuple[str, str]:
    return token, stem(token)


def _lookup(words: tuple[str, ...], table: dict[str, tuple[str, ...]]) -> frozenset[str]:
    forms = {form for word in words for form in _forms(word)}
    return frozenset(name for name, members in table.items() if forms & set(members))


@dataclass(frozen=True)
class ItemText:
    """Everything the mapper compares. A pure function of one description and its unit."""

    text: str
    unit: str
    numbers: tuple[str, ...]
    skeleton: str
    stems: frozenset[str]
    synonym_stems: frozenset[str]
    materials: frozenset[str]
    actions: frozenset[str]
    latin: frozenset[str]
    contrasts: tuple[tuple[str, frozenset[int]], ...]
    without: bool

    @property
    def signature(self) -> str:
        return hashlib.sha256(f"{self.unit or 'missing'}\0{self.text}".encode()).hexdigest()


@lru_cache(maxsize=20000)
def describe(text: str, unit: str | None) -> ItemText:
    words = tokens(text)
    alpha = tuple(word for word in words if not word[0].isdigit() and word not in {"م2", "م3"})
    stems = frozenset(stem(word) for word in alpha if stem(word) not in lexicon.FILLER)
    forms = {form for word in alpha for form in _forms(word)}
    contrasts = []
    for name, sides in lexicon.CONTRASTS.items():
        hit = frozenset(index for index, side in enumerate(sides) if forms & set(side))
        if hit:
            contrasts.append((name, hit))
    return ItemText(
        text=" ".join(words),
        unit=unit_class(unit),
        numbers=tuple(sorted(word for word in words if word[0].isdigit())),
        skeleton=" ".join(alpha),
        stems=stems,
        synonym_stems=frozenset(_SYNONYM.get(word, word) for word in stems),
        materials=_lookup(alpha, lexicon.MATERIALS),
        actions=_lookup(alpha, lexicon.ACTIONS),
        latin=frozenset(word for word in alpha if word.isascii() and word not in lexicon.FILLER),
        contrasts=tuple(contrasts),
        without=bool(forms & set(lexicon.WITHOUT)),
    )
