"""Project-aware BOQ item selection. Baseline frequent retrieval remains available."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.retrieve import HistoricalIndex, HistoricalItem
from dyar_ai_engine.mvp.types import InclusionStatus


AREA_FAMILIES = {
    "paint",
    "paint_plastic",
    "paint_oil",
    "plaster",
    "ceramic_tile",
    "porcelain_tile",
    "marble",
    "gypsum_ceiling",
    "gypsum_board",
    "parquet",
    "wallpaper",
    "waterproofing",
}

ROOM_FAMILY = {
    "bathroom": {"ceramic_tile", "porcelain_tile", "plumbing", "sanitary", "waterproofing"},
    "kitchen": {"kitchen"},
    "living": {"paint", "paint_plastic", "plaster"},
    "bedroom": {"paint", "paint_plastic", "plaster"},
    "terrace": {"waterproofing"},
}

COUNT_UNITS = {"pcs", "ls", "item", "no", "each", "lump"}

_UNSUPPORTED_HINTS = ("3d-max", "3dmax", "shop drawing", "shop drawings")


@dataclass
class SelectedItem:
    item: HistoricalItem
    inclusion: InclusionStatus
    reason: str


def family_compatible(item_family: str, inferred: set[str]) -> bool:
    if item_family in inferred:
        return True
    if item_family.startswith("paint") and any(token.startswith("paint") for token in inferred):
        return True
    if item_family in {"gypsum_ceiling", "gypsum_board"} and (
        "gypsum_ceiling" in inferred or "gypsum_board" in inferred
    ):
        return True
    if item_family in {"ceramic_tile", "porcelain_tile"} and (
        "ceramic_tile" in inferred or "porcelain_tile" in inferred
    ):
        return True
    return False


def jaccard(left: set[str], right: set[str]) -> float:
    if not left or not right:
        return 0.0
    return len(left & right) / len(left | right)


def nearest_projects(index: HistoricalIndex, inferred: set[str], *, k: int = 3) -> list[str]:
    ranked = sorted(
        index.project_families.items(),
        key=lambda pair: (-jaccard(inferred, pair[1]), pair[0]),
    )
    return [anon for anon, _ in ranked[:k]]


def _spec(item: HistoricalItem) -> str:
    parts = item.catalog_key.split("|")
    return parts[1] if len(parts) > 1 else "nospec"


def _unsupported(item: HistoricalItem) -> bool:
    hay = item.description.casefold()
    return any(hint in hay for hint in _UNSUPPORTED_HINTS)


def select_items_v2(index: HistoricalIndex, ctx: InferenceContext) -> list[SelectedItem]:
    inferred = ctx.family_set()
    for room in ctx.room_types:
        inferred |= ROOM_FAMILY.get(room, set())
    if ctx.property_type == "villa":
        inferred |= {"waterproofing", "plaster", "paint"}
    blob = (ctx.blob or "").replace("×", "x").replace("*", "x")
    nearest = nearest_projects(index, inferred, k=3) if inferred else []
    nearest_keys: set[str] = set()
    for anon in nearest:
        nearest_keys |= index.project_keys.get(anon, set())

    frequent = [item for item in index.items if item.project_count >= 2 and not _unsupported(item)]
    rare = [item for item in index.items if item.project_count == 1 and not _unsupported(item)]
    groups: dict[tuple[str, str], list[HistoricalItem]] = defaultdict(list)
    for item in frequent:
        groups[(item.family, item.unit)].append(item)

    chosen: dict[str, SelectedItem] = {}

    def _put(item: HistoricalItem, inclusion: InclusionStatus, reason: str) -> None:
        prev = chosen.get(item.catalog_key)
        rank = {"required": 3, "optional": 2, "confirm": 1, "unsupported": 0}
        if prev is None or rank[inclusion] > rank[prev.inclusion]:
            chosen[item.catalog_key] = SelectedItem(item=item, inclusion=inclusion, reason=reason)

    for (family, unit), members in groups.items():
        nospec = [item for item in members if _spec(item) in {"", "nospec"}]
        sized = [item for item in members if _spec(item) not in {"", "nospec"}]
        for item in nospec:
            _put(item, "required", "frequent-nospec")
        evidenced = [item for item in sized if _spec(item).casefold() in blob.casefold()]
        if evidenced:
            for item in evidenced:
                _put(item, "required", "spec-in-documents")
            for item in sized:
                if item not in evidenced:
                    _put(item, "optional", "unevidenced-size")
        elif not nospec:
            top = sorted(sized, key=lambda item: (-item.project_count, item.catalog_key))[:1]
            for item in top:
                _put(item, "required", "top-size-representative")
            for item in sized:
                if item not in top:
                    _put(item, "optional", "duplicate-size")
        else:
            for item in sized:
                _put(item, "optional", "duplicate-size-with-nospec")

    for item in rare:
        matches = family_compatible(item.family, inferred) if inferred else False
        in_nearest = item.catalog_key in nearest_keys
        if matches or in_nearest:
            _put(item, "confirm", "rare-valid-candidate")

    if inferred:
        for item in frequent:
            if family_compatible(item.family, inferred) and item.catalog_key not in chosen:
                _put(item, "required", "scope-family")

    selected = list(chosen.values())
    if not selected:
        for item in index.items:
            if item.project_count >= 1:
                selected.append(SelectedItem(item=item, inclusion="confirm", reason="fallback-sparse-index"))
            if len(selected) >= 40:
                break
    return selected
