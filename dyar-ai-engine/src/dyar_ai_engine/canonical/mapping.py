"""Four-state identity mapping. Only strict evidence merges; similarity only proposes."""

from __future__ import annotations

import difflib
import hashlib
import json
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from dyar_ai_engine.canonical.lexicon import FILLER, LEXICON_VERSION
from dyar_ai_engine.canonical.normalize import NORMALIZATION_VERSION, ItemText, describe
from dyar_ai_engine.etl.taxonomy import _FAMILY_SYNONYMS, normalize_description

MAPPING_VERSION = "1.0.0"
LEXICAL_CANDIDATE = 0.72
EMBEDDING_CANDIDATE = 0.88
EMBEDDING_MIN_LEXICAL = 0.35

Relation = Literal["confirmed_equivalent", "candidate_review", "distinct_specification"]
State = Literal[
    "confirmed_equivalent", "candidate_review", "distinct_specification", "genuinely_unique"
]
Decision = Literal["same", "different", "unsure"]


@dataclass(frozen=True)
class SourceItem:
    """One old identity. Projects are where it was contracted."""

    catalog_key: str
    description: str
    unit: str
    projects: frozenset[str]

    @property
    def features(self) -> ItemText:
        return describe(self.description, self.unit)


@dataclass(frozen=True)
class Pair:
    left: str
    right: str
    relation: Relation
    reason: str
    lexical: float
    embedding: float | None = None
    flags: tuple[str, ...] = ()

    @property
    def pair_id(self) -> str:
        return pair_id(self.left, self.right)


def pair_id(left: str, right: str) -> str:
    joined = "\0".join(sorted((left, right)))
    return "p:" + hashlib.sha256(joined.encode()).hexdigest()[:16]


def _family(text: str) -> str:
    """Built-in taxonomy only, so runtime synonyms can never change an identity."""
    folded = normalize_description(text)
    for phrase, family in _FAMILY_SYNONYMS:
        if normalize_description(phrase) in folded:
            return family
    return "other"


def canonical_id(description: str, unit: str | None) -> str:
    """Pure function of one row. No other project's text can influence it."""
    item = describe(description, unit)
    size = next((value for value in item.numbers if "x" in value), "nospec")
    return f"{_family(item.text)}|{size}|{item.unit or 'unstated'}|c:{item.signature[:12]}"


def lexical_similarity(left: ItemText, right: ItemText) -> float:
    a, b = left.synonym_stems, right.synonym_stems
    dice = 2 * len(a & b) / (len(a) + len(b)) if a and b else 0.0
    matcher = difflib.SequenceMatcher(None, left.skeleton, right.skeleton, autojunk=False)
    if matcher.quick_ratio() <= dice:
        return dice
    return max(dice, matcher.ratio())


def conflict(left: ItemText, right: ItemText) -> str | None:
    """A stated difference in specification. None when nothing stated disagrees."""
    if left.unit and right.unit and left.unit != right.unit:
        return "different_unit"
    if left.numbers and right.numbers and left.numbers != right.numbers:
        return "different_dimension_or_number"
    if (
        left.materials
        and right.materials
        and not (left.materials <= right.materials or right.materials <= left.materials)
    ):
        return "different_material"
    sides = dict(right.contrasts)
    for name, mine in left.contrasts:
        if name in sides and not mine & sides[name]:
            return f"different_{name}"
    if left.without != right.without:
        return "different_exclusion"
    if left.actions and right.actions and left.actions != right.actions:
        return "different_scope_of_work"
    if left.latin and right.latin and not left.latin & right.latin:
        return "different_code_or_brand"
    return None


def _one_sided(left: ItemText, right: ItemText) -> tuple[str, ...]:
    flags = []
    if left.unit != right.unit:
        flags.append("unit_missing_on_one_side")
    if left.numbers != right.numbers:
        flags.append("number_on_one_side")
    if left.materials != right.materials:
        flags.append("material_on_one_side")
    if left.actions != right.actions:
        flags.append("scope_on_one_side")
    if left.latin != right.latin:
        flags.append("code_or_brand_on_one_side")
    if {name for name, _ in left.contrasts} != {name for name, _ in right.contrasts}:
        flags.append("location_or_object_on_one_side")
    return tuple(flags)


def compare(
    left: SourceItem, right: SourceItem, *, cosine: float | None = None
) -> Pair | None:
    """Relation of two old identities, or None when they are simply unrelated."""
    a, b = left.features, right.features
    first, second = sorted((left.catalog_key, right.catalog_key))

    def _pair(relation: Relation, reason: str, score: float, flags: tuple[str, ...] = ()) -> Pair:
        return Pair(first, second, relation, reason, round(score, 4), cosine, flags)

    if a.text == b.text:
        if a.unit == b.unit and a.unit:
            return _pair("confirmed_equivalent", "same_text_after_normalization", 1.0)
        if a.unit and b.unit:
            return _pair("distinct_specification", "different_unit", 1.0)
        return _pair("candidate_review", "same_text_unit_not_stated", 1.0, _one_sided(a, b))
    lexical = lexical_similarity(a, b)
    semantic = (
        cosine is not None and cosine >= EMBEDDING_CANDIDATE and lexical >= EMBEDDING_MIN_LEXICAL
    )
    if lexical < LEXICAL_CANDIDATE and not semantic:
        return None
    stated = conflict(a, b)
    if stated:
        return _pair("distinct_specification", stated, lexical)
    if sorted(a.text.split()) == sorted(b.text.split()):
        reason = "same_words_different_order"
    elif a.stems == b.stems and a.numbers == b.numbers:
        reason = "same_words_different_affixes"
    elif a.synonym_stems == b.synonym_stems:
        reason = "synonyms"
    elif a.synonym_stems < b.synonym_stems or b.synonym_stems < a.synonym_stems:
        reason = "one_description_adds_detail"
    elif lexical >= LEXICAL_CANDIDATE:
        reason = "similar_wording"
    else:
        reason = "similar_meaning_embedding_only"
    return _pair("candidate_review", reason, lexical, _one_sided(a, b))


def compare_all(
    items: Iterable[SourceItem], cosine: dict[tuple[str, str], float] | None = None
) -> list[Pair]:
    rows = sorted(items, key=lambda item: item.catalog_key)
    found = []
    for index, left in enumerate(rows):
        for right in rows[index + 1 :]:
            score = (cosine or {}).get((left.catalog_key, right.catalog_key))
            pair = compare(left, right, cosine=score)
            if pair is not None:
                found.append(pair)
    return found


@dataclass
class IdentityMap:
    """Old identity to canonical identity, from strict rules plus owner-approved pairs."""

    canonical: dict[str, str]
    decisions: dict[str, Decision] = field(default_factory=dict)
    version: str = MAPPING_VERSION
    normalization_version: str = NORMALIZATION_VERSION
    lexicon_version: str = LEXICON_VERSION
    built_from: tuple[str, ...] = ()

    def resolve(self, catalog_key: str) -> str:
        return self.canonical.get(catalog_key, catalog_key)

    @property
    def merged_groups(self) -> dict[str, list[str]]:
        groups: dict[str, list[str]] = defaultdict(list)
        for old, new in self.canonical.items():
            groups[new].append(old)
        return {new: sorted(old) for new, old in groups.items() if len(old) > 1}

    def save(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {**self.__dict__, "built_from": list(self.built_from)}
        path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=1, sort_keys=True) + "\n",
            encoding="utf-8",
        )
        return path

    @classmethod
    def load(cls, path: Path) -> IdentityMap:
        payload = json.loads(path.read_text(encoding="utf-8"))
        payload["built_from"] = tuple(payload["built_from"])
        loaded = cls(**payload)
        current = (MAPPING_VERSION, NORMALIZATION_VERSION, LEXICON_VERSION)
        stored = (loaded.version, loaded.normalization_version, loaded.lexicon_version)
        if stored != current:
            raise ValueError(f"mapping built with versions {stored}, code has {current}; rebuild")
        return loaded


def build_identity_map(
    items: Iterable[SourceItem],
    *,
    approved: Iterable[tuple[str, str]] = (),
    decisions: dict[str, Decision] | None = None,
    held_out: str | None = None,
) -> IdentityMap:
    """Resolve every item. `held_out` blocks any merge that rests on that project's text.

    The strict identity is a pure function of one row, so it cannot leak. Owner-approved pairs
    can, so a fold keeps a pair only when both descriptions also occur in another project.
    """
    rows = {item.catalog_key: item for item in items}
    canonical = {key: canonical_id(item.description, item.unit) for key, item in rows.items()}
    parent = {value: value for value in canonical.values()}

    def _root(value: str) -> str:
        while parent[value] != value:
            value = parent[value]
        return value

    for left, right in approved:
        if left not in rows or right not in rows:
            continue
        if held_out and any(not rows[key].projects - {held_out} for key in (left, right)):
            continue
        a, b = sorted((_root(canonical[left]), _root(canonical[right])))
        parent[b] = a
    return IdentityMap(
        canonical={key: _root(value) for key, value in sorted(canonical.items())},
        decisions=dict(decisions or {}),
        built_from=tuple(
            sorted({name for item in rows.values() for name in item.projects} - {held_out or ""})
        ),
    )


# Strongest explanation first. Used to give each unmatched identity exactly one reason.
_RANK = {
    "same_text_after_normalization": 0,
    "same_text_unit_not_stated": 1,
    "same_words_different_order": 2,
    "same_words_different_affixes": 3,
    "synonyms": 4,
    "one_description_adds_detail": 6,
    "similar_wording": 7,
    "similar_meaning_embedding_only": 8,
}
STATE_ORDER: dict[str, int] = {
    "confirmed_equivalent": 0,
    "candidate_review": 1,
    "distinct_specification": 2,
}


def _strength(pair: Pair) -> tuple[int, int, float]:
    return (STATE_ORDER[pair.relation], _RANK.get(pair.reason, 5), -pair.lexical)


def best_pairs(
    items: Iterable[SourceItem], pairs: Iterable[Pair], *, other_project: bool = True
) -> dict[str, Pair]:
    """Strongest relation of each identity, optionally only to identities in other projects."""
    rows = {item.catalog_key: item for item in items}
    best: dict[str, Pair] = {}
    for pair in pairs:
        for mine, theirs in ((pair.left, pair.right), (pair.right, pair.left)):
            if other_project and not rows[theirs].projects - rows[mine].projects:
                continue
            if mine not in best or _strength(pair) < _strength(best[mine]):
                best[mine] = pair
    return best


def states(items: Iterable[SourceItem], pairs: Iterable[Pair]) -> dict[str, State]:
    rows = list(items)
    best = best_pairs(rows, pairs, other_project=False)
    return {
        item.catalog_key: best[item.catalog_key].relation
        if item.catalog_key in best
        else "genuinely_unique"
        for item in rows
    }


def is_generic(item: ItemText) -> bool:
    """One-word descriptions say too little to trust across projects."""
    return len([word for word in item.stems if word not in FILLER]) < 2
