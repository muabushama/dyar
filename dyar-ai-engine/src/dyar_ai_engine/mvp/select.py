"""Project-aware BOQ item selection. Baseline frequent retrieval remains available."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.retrieve import HistoricalIndex, HistoricalItem, select_items
from dyar_ai_engine.mvp.types import InclusionStatus
from dyar_ai_engine.mvp.vision_semantic import VisionEvidence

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

# Design-service lines in historical BOQs stay selectable. Generation of 3D is deferred;
# that is not a reason to drop historically contracted shop-drawing items.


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
    tiles = {"ceramic_tile", "porcelain_tile"}
    return item_family in tiles and bool(inferred & tiles)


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


def _is_design_service(item: HistoricalItem) -> bool:
    hay = item.description.casefold()
    return any(hint in hay for hint in ("3d-max", "3dmax", "shop drawing", "shop drawings"))


def select_items_v1(index: HistoricalIndex) -> list[SelectedItem]:
    items = select_items(index.items, min_projects=2)
    return [
        SelectedItem(
            item=item,
            inclusion="required",
            reason="v1-frequent" + ("-design-service" if _is_design_service(item) else ""),
        )
        for item in items
    ]


def select_items_visual(
    index: HistoricalIndex, ctx: InferenceContext, evidence: VisionEvidence
) -> list[SelectedItem]:
    """V1 items adjusted by render evidence. Vision alone never makes an item required."""
    text = ctx.family_set()
    nearest = nearest_projects(index, text | evidence.families(), k=3)
    nearest_keys = {key for anon in nearest for key in index.project_keys.get(anon, set())}
    chosen: list[SelectedItem] = []
    taken: set[str] = set()
    for row in select_items_v1(index):
        family = row.item.family
        taken.add(row.item.catalog_key)
        if family in evidence.not_seen and family not in text:
            row = SelectedItem(item=row.item, inclusion="confirm", reason="not-seen-in-renders")
        elif family in evidence.present:
            row.reason += f" {_pages(evidence, family)}"
        chosen.append(row)
    for item in index.items:
        if item.catalog_key in taken or item.catalog_key not in nearest_keys:
            continue
        if item.family in evidence.present:
            chosen.append(
                SelectedItem(
                    item=item,
                    inclusion="optional",
                    reason=f"visual-candidate-comparable-project {_pages(evidence, item.family)}",
                )
            )
    return chosen


def _pages(evidence: VisionEvidence, family: str) -> str:
    pages = evidence.present[family]
    shown = ",".join(str(page) for page in pages[:5])
    more = f"+{len(pages) - 5}" if len(pages) > 5 else ""
    return f"render_pages={shown}{more}"


def select_items_v3(index: HistoricalIndex, ctx: InferenceContext) -> list[SelectedItem]:
    """V1 required set plus scoped rare candidates. Does not drop design-service BOQ lines."""
    inferred = ctx.family_set()
    vision = ctx.vision_families()
    for room in ctx.room_types:
        inferred |= ROOM_FAMILY.get(room, set())
    if ctx.property_type == "villa":
        inferred |= {"waterproofing", "plaster", "paint"}
    nearest = nearest_projects(index, inferred | vision, k=3) if (inferred or vision) else []
    nearest_keys: set[str] = set()
    for anon in nearest:
        nearest_keys |= index.project_keys.get(anon, set())
    chosen: dict[str, SelectedItem] = {}
    for row in select_items_v1(index):
        chosen[row.item.catalog_key] = row
    for item in index.items:
        if item.catalog_key in chosen:
            continue
        if item.project_count != 1:
            continue
        matches = family_compatible(item.family, inferred) if inferred else False
        vision_hit = family_compatible(item.family, vision) if vision else False
        in_nearest = item.catalog_key in nearest_keys
        if matches and in_nearest:
            chosen[item.catalog_key] = SelectedItem(
                item=item, inclusion="required", reason="v3-rare-scope-nearest"
            )
        elif vision_hit and matches:
            chosen[item.catalog_key] = SelectedItem(
                item=item, inclusion="required", reason="v3-rare-text-and-vision"
            )
        elif vision_hit:
            chosen[item.catalog_key] = SelectedItem(
                item=item, inclusion="optional", reason="v3-vision-candidate"
            )
        elif matches:
            chosen[item.catalog_key] = SelectedItem(
                item=item, inclusion="optional", reason="v3-rare-candidate"
            )
        elif _is_design_service(item):
            chosen[item.catalog_key] = SelectedItem(
                item=item, inclusion="optional", reason="v3-design-service-rare"
            )
    return list(chosen.values())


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

    frequent = [item for item in index.items if item.project_count >= 2]
    rare = [item for item in index.items if item.project_count == 1]
    groups: dict[tuple[str, str], list[HistoricalItem]] = defaultdict(list)
    for item in frequent:
        groups[(item.family, item.unit)].append(item)

    chosen: dict[str, SelectedItem] = {}

    def _put(item: HistoricalItem, inclusion: InclusionStatus, reason: str) -> None:
        prev = chosen.get(item.catalog_key)
        rank = {"required": 3, "optional": 2, "confirm": 1, "unsupported": 0}
        if prev is None or rank[inclusion] > rank[prev.inclusion]:
            chosen[item.catalog_key] = SelectedItem(item=item, inclusion=inclusion, reason=reason)

    for (_family, _unit), members in groups.items():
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
                selected.append(
                    SelectedItem(item=item, inclusion="confirm", reason="fallback-sparse-index")
                )
            if len(selected) >= 40:
                break
    return selected
