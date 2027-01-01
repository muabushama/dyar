"""Input sensitivity: different features must change predictions."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

from dyar_ai_engine.mvp.estimate import estimate_line
from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.retrieve import load_index
from dyar_ai_engine.mvp.select import nearest_projects, select_items_v3


def run_sensitivity(artifact_root: Path, *, holdout_anon_id: str | None) -> dict[str, object]:
    index = load_index(artifact_root, exclude_anon_id=None, holdout_anon_id=holdout_anon_id)
    variants = {
        "small_paint_living": InferenceContext(
            indoor_area_m2=Decimal("80"),
            property_type="apartment",
            room_types=["living", "bedroom"],
            room_count=2,
            scope_families=["paint", "plaster"],
        ),
        "large_villa_bath": InferenceContext(
            indoor_area_m2=Decimal("320"),
            property_type="villa",
            room_types=["living", "bathroom", "kitchen"],
            room_count=6,
            scope_families=["paint", "ceramic_tile", "kitchen", "gypsum_ceiling"],
            design_families=["gypsum_ceiling"],
        ),
        "kitchen_only": InferenceContext(
            indoor_area_m2=Decimal("40"),
            property_type="apartment",
            room_types=["kitchen"],
            room_count=1,
            scope_families=["kitchen"],
        ),
        "kitchen_plus_vision_marble": InferenceContext(
            indoor_area_m2=Decimal("40"),
            property_type="apartment",
            room_types=["kitchen"],
            room_count=1,
            scope_families=["kitchen"],
            design_families=["marble"],
        ),
    }
    snapshots: dict[str, dict[str, object]] = {}
    full_required: dict[str, set[str]] = {}
    full_optional: dict[str, set[str]] = {}
    for name, ctx in variants.items():
        selected = select_items_v3(index, ctx)
        neighbors = nearest_projects(index, ctx.family_set() | ctx.vision_families(), k=3)
        required = [row for row in selected if row.inclusion == "required"]
        optional = [row for row in selected if row.inclusion in {"optional", "confirm"}]
        lines = [
            estimate_line(
                row.item,
                ctx,
                neighbor_ids=neighbors,
                inclusion=row.inclusion,
                reason=row.reason,
            )
            for row in required
        ]
        full_required[name] = {row.item.catalog_key for row in required}
        full_optional[name] = {row.item.catalog_key for row in optional}
        snapshots[name] = {
            "n_required": len(required),
            "n_optional": len(optional),
            "families": sorted({line.category for line in lines}),
            "qty_sum": str(
                sum((line.quantity or Decimal("0") for line in lines), Decimal("0"))
            ),
            "cost_complete": str(
                sum(
                    (line.line_total or Decimal("0") for line in lines if line.total_complete),
                    Decimal("0"),
                )
            ),
            "keys_sample": sorted(line.item_code for line in lines)[:12],
        }
    names = list(variants)
    pairwise_item_change = any(
        full_required[names[i]] != full_required[names[j]]
        or full_optional[names[i]] != full_optional[names[j]]
        for i in range(len(names))
        for j in range(i + 1, len(names))
    )
    vision_changes_optional = (
        full_optional["kitchen_only"] != full_optional["kitchen_plus_vision_marble"]
    )
    qty_change = len({snapshots[name]["qty_sum"] for name in names}) > 1
    family_change = len({tuple(snapshots[name]["families"]) for name in names}) > 1
    passed = pairwise_item_change or qty_change or family_change
    return {
        "passed": passed,
        "item_selection_changed": pairwise_item_change,
        "vision_changes_optional_candidates": vision_changes_optional,
        "quantities_changed": qty_change,
        "families_changed": family_change,
        "variants": snapshots,
        "note": (
            "Variants use authorized feature dimensions on the development index; "
            "they are sensitivity probes, not extra evaluation projects. "
            "Vision families affect optional candidates, not a dump of every historical key."
        ),
    }
