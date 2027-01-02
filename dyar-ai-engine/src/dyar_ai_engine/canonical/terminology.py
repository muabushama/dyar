"""What public catalogue text contributes: evidence for synonyms, and a check for exact overlap."""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from pathlib import Path

import pandas as pd

from dyar_ai_engine.canonical.lexicon import FILLER, SYNONYMS
from dyar_ai_engine.canonical.mapping import SourceItem
from dyar_ai_engine.canonical.normalize import normalize_item_text, stem, tokens

CWICR_AR = "DDC_CWICR_AR_DUBAI_Catalog.csv"
CWICR_EN = "DDC_CWICR_ENG_TORONTO_Catalog.csv"
CWICR_LICENSE = "Apache-2.0 for structure and metadata; prices excluded"
MIN_NAMES = 3


def parallel_names(cwicr: Path) -> pd.DataFrame:
    """Arabic and English names of the same resource code, as published."""
    columns = ["resource_code", "name", "unit", "type", "category"]
    arabic = pd.read_csv(cwicr / CWICR_AR, usecols=columns)
    english = pd.read_csv(cwicr / CWICR_EN, usecols=["resource_code", "name", "unit"])
    return arabic.merge(english, on="resource_code", suffixes=("_ar", "_en")).dropna(
        subset=["name_ar", "name_en"]
    )


def synonym_support(names: pd.DataFrame) -> dict[str, dict[str, object]]:
    """For each synonym, whether the catalogue translates both words with a shared English word."""
    translations: dict[str, Counter[str]] = defaultdict(Counter)
    seen: Counter[str] = Counter()
    background: Counter[str] = Counter()
    for arabic, english in zip(names["name_ar"], names["name_en"], strict=True):
        words = {word for word in tokens(str(english)) if len(word) > 2 and word not in FILLER}
        background.update(words)
        for word in {stem(token) for token in tokens(str(arabic))}:
            seen[word] += 1
            translations[word].update(words)
    total = len(names)

    def _top(word: str) -> set[str]:
        lift = {
            term: (count / seen[word]) / (background[term] / total)
            for term, count in translations[word].items()
            if count / seen[word] >= 0.25
        }
        return set(sorted(lift, key=lambda term: (-lift[term], term))[:4])

    out: dict[str, dict[str, object]] = {}
    for word, variants in SYNONYMS.items():
        for variant in variants:
            enough = seen[word] >= MIN_NAMES and seen[variant] >= MIN_NAMES
            shared = sorted(_top(word) & _top(variant)) if enough else []
            out[f"{variant} -> {word}"] = {
                "catalogue_names": [seen[variant], seen[word]],
                "status": "supported" if shared else "not_supported" if enough else "too_rare",
                "shared_english": shared,
            }
    return out


def external_overlap(
    items: Sequence[SourceItem], sources: dict[str, Iterable[str]]
) -> dict[str, dict[str, object]]:
    """Exact normalized matches and word coverage of project items by each external source."""
    texts = {item.features.text for item in items}
    words = Counter(word for item in items for word in item.features.stems)
    covered: set[str] = set()
    out: dict[str, dict[str, object]] = {}
    for name, rows in sources.items():
        normalized = {normalize_item_text(str(row)) for row in rows}
        known = {stem(word) for row in normalized for word in row.split()}
        hit = {word for word in words if word in known}
        out[name] = {
            "distinct_descriptions": len(normalized),
            "project_items_with_identical_text": len(texts & normalized),
            "project_words_covered": round(len(hit) / len(words), 4) if words else 0.0,
            "project_words_added_over_previous_sources": len(hit - covered),
        }
        covered |= hit
    return out
