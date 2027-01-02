"""Versioned training tables for item matching and item applicability. Private; never in git."""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from dyar_ai_engine.canonical.apply import canonicalize_contracted, representatives
from dyar_ai_engine.canonical.mapping import Decision, IdentityMap, Pair, SourceItem
from dyar_ai_engine.canonical.normalize import describe
from dyar_ai_engine.canonical.terminology import CWICR_LICENSE
from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.vision_semantic import RenderObservation, VisionEvidence

DATASET_VERSION = "1.1.0"
LABEL_STATUS = ("actual", "derived", "provisional", "unresolved")
PRIVATE_LICENSE = "DYAR private; internal use only"
CWICR_SNAPSHOT = "2026-12-28"


def _components(pairs: Sequence[Pair]) -> dict[str, str]:
    """Connected items share a group, so a split by group cannot leak near-duplicates."""
    from dyar_ai_engine.canonical.evaluate import merged_labels

    return merged_labels((pair.left, pair.right) for pair in pairs)


def matching_rows(
    items: Sequence[SourceItem], pairs: Sequence[Pair], decisions: dict[str, Decision]
) -> list[dict[str, object]]:
    rows = {item.catalog_key: item for item in items}
    group = _components(pairs)
    out = []
    for pair in pairs:
        left, right = rows[pair.left], rows[pair.right]
        decision = decisions.get(pair.pair_id)
        if pair.relation == "confirmed_equivalent":
            label, status = 1, "derived"
        elif pair.relation == "distinct_specification":
            label, status = 0, "derived"
        elif decision in {"same", "different"}:
            label, status = int(decision == "same"), "actual"
        else:
            label, status = None, "unresolved"
        out.append(
            {
                "pair_id": pair.pair_id,
                "domain": "residential_finishing_boq",
                "source": "dyar_development_boq",
                "license": PRIVATE_LICENSE,
                "text_a": left.description,
                "text_b": right.description,
                "language_a": "ar",
                "language_b": "ar",
                "unit_a": left.features.unit or None,
                "unit_b": right.features.unit or None,
                "projects_a": json.dumps(sorted(left.projects)),
                "projects_b": json.dumps(sorted(right.projects)),
                "label": label,
                "label_status": status,
                "label_rule": "owner_decision" if status == "actual" else pair.reason,
                "state": pair.relation,
                "lexical_similarity": pair.lexical,
                "embedding_similarity": pair.embedding,
                "one_sided_differences": json.dumps(pair.flags),
                "split_group": f"dyar:{group[pair.left]}",
                "source_date": None,
                "source_date_status": "unresolved",
            }
        )
    return out


def catalogue_rows(names: pd.DataFrame, categories: Sequence[str]) -> list[dict[str, object]]:
    """CWICR translations of one code (published pairs) and same-wording, other-size negatives."""
    chosen = names[names["category"].isin(categories) & (names["type"] == "Material")]
    base = {
        "domain": "construction_resource_catalogue",
        "source": "cwicr",
        "license": CWICR_LICENSE,
        "projects_a": "[]",
        "projects_b": "[]",
        "lexical_similarity": None,
        "embedding_similarity": None,
        "one_sided_differences": "[]",
        "source_date": CWICR_SNAPSHOT,
        "source_date_status": "snapshot_download_date",
    }

    def _unit(value: object) -> str | None:
        return describe("", "" if pd.isna(value) else str(value)).unit or None

    out = []
    skeletons: dict[str, list[dict[str, object]]] = {}
    for row in chosen.to_dict("records"):
        code = str(row["resource_code"])
        item = describe(str(row["name_ar"]), None)
        skeletons.setdefault(item.skeleton, []).append({**row, "numbers": item.numbers})
        out.append(
            {
                **base,
                "pair_id": f"cwicr:{code}",
                "text_a": str(row["name_ar"]),
                "text_b": str(row["name_en"]),
                "language_a": "ar",
                "language_b": "en",
                "unit_a": _unit(row["unit_ar"]),
                "unit_b": _unit(row["unit_en"]),
                "label": 1,
                "label_status": "actual",
                "label_rule": "same_resource_code",
                "state": "confirmed_equivalent",
                "split_group": f"cwicr:{hashlib.sha256(item.skeleton.encode()).hexdigest()[:12]}",
            }
        )
    for skeleton, members in skeletons.items():
        for left, right in zip(members, members[1:], strict=False):
            if left["numbers"] == right["numbers"]:
                continue
            out.append(
                {
                    **base,
                    "pair_id": f"cwicr:{left['resource_code']}~{right['resource_code']}",
                    "text_a": str(left["name_ar"]),
                    "text_b": str(right["name_ar"]),
                    "language_a": "ar",
                    "language_b": "ar",
                    "unit_a": _unit(left["unit_ar"]),
                    "unit_b": _unit(right["unit_ar"]),
                    "label": 0,
                    "label_status": "derived",
                    "label_rule": "different_dimension_or_number",
                    "state": "distinct_specification",
                    "split_group": f"cwicr:{hashlib.sha256(skeleton.encode()).hexdigest()[:12]}",
                }
            )
    return out


def _vision_state(evidence: VisionEvidence | None, family: str) -> str:
    if evidence is None:
        return "no_renders"
    if family in evidence.present:
        return "seen"
    return "not_seen" if family in evidence.not_seen else "inconclusive"


def applicability_rows(
    contracted: pd.DataFrame,
    catalog: pd.DataFrame,
    identity: IdentityMap,
    contexts: dict[str, InferenceContext],
    evidence: dict[str, VisionEvidence],
    billing: dict[tuple[str, str], str] | None = None,
) -> list[dict[str, object]]:
    """One row per project and known item. Absent means absent from the BOQ, not from the site.

    A never-billed or unresolved line stays a positive example only as a provisional label.
    """
    from dyar_ai_engine.etl.taxonomy import classify_family

    frame = canonicalize_contracted(contracted, identity)
    last = frame.drop_duplicates(["anon_id", "catalog_key"], keep="last")
    actual = {
        (str(row["anon_id"]), str(row["catalog_key"])): row for row in last.to_dict("records")
    }
    projects = sorted(contexts)
    holders: dict[str, set[str]] = {}
    for anon, key in actual:
        holders.setdefault(key, set()).add(anon)
    source = {str(row["catalog_key"]): row for row in catalog.to_dict("records")}
    shown = representatives(contracted, identity)
    from dyar_ai_engine.canonical.billing import canonical_status

    rolled = canonical_status(billing, identity.canonical) if billing is not None else {}
    out = []
    for anon in projects:
        ctx = contexts[anon]
        vision = evidence.get(anon)
        for key in sorted(holders):
            item = source[shown[key]]
            family = str(item["family"])
            if family == "other":
                family = classify_family(str(item["description_normalized"]))
            row = actual.get((anon, key))
            value = row["quantity.value"] if row is not None else None
            state = str(row["quantity.presence"]) if row is not None else "not_in_boq"
            if row is None:
                billing_status = "not_in_boq"
            elif billing is None:
                billing_status = "contracted"
            else:
                billing_status = rolled.get((anon, key), "unresolved")
            provisional = row is not None and billing_status in {"never_billed", "unresolved"}
            out.append(
                {
                    "project_id": anon,
                    "canonical_id": key,
                    "description": str(item["description_normalized"]),
                    "unit": describe("", str(item["unit"])).unit or None,
                    "family": family,
                    "family_status": "derived",
                    "label": int(row is not None),
                    "label_status": "provisional" if provisional else "actual",
                    "label_meaning": "item is a line of the listed BOQ",
                    "billing_status": billing_status,
                    "quantity": str(value) if state in {"present", "zero"} else None,
                    "quantity_state": state,
                    "quantity_status": "actual" if state in {"present", "zero"} else "unresolved",
                    "other_projects_with_item": len(holders[key] - {anon}),
                    "known_outside_project": bool(holders[key] - {anon}),
                    "property_type": ctx.property_type,
                    "indoor_area_m2": str(ctx.indoor_area_m2) if ctx.indoor_area_m2 else None,
                    "room_types": json.dumps(sorted(ctx.room_types)),
                    "scope_families": json.dumps(sorted(ctx.family_set())),
                    "family_named_in_documents": family in ctx.family_set(),
                    "document_feature_status": "derived",
                    "vision_state": _vision_state(vision, family),
                    "vision_supporting_views": len(vision.present.get(family, []))
                    if vision
                    else None,
                    "vision_status": "provisional" if vision else "unresolved",
                    "domain": "residential_finishing_boq",
                    "source": "dyar_development_projects",
                    "license": PRIVATE_LICENSE,
                    "source_date": None,
                    "source_date_status": "unresolved",
                }
            )
    return out


def vision_rows(observations: dict[str, list[RenderObservation]]) -> list[dict[str, object]]:
    return [
        {
            "project_id": anon,
            "page": item.page_number,
            "image_sha256": item.image_sha256,
            "vision_room": item.vision_room,
            "document_rooms": json.dumps(item.document_rooms),
            **{f"score_{name}": value for name, value in sorted(item.scores.items())},
            "label_status": "provisional",
            "source": "cached local SmolVLM2-2.2B-Instruct observation",
            "license": PRIVATE_LICENSE,
            "domain": "interior_render",
        }
        for anon, rows in sorted(observations.items())
        for item in rows
    ]


def write_dataset(
    directory: Path, name: str, rows: list[dict[str, object]], provenance: dict[str, object]
) -> dict[str, object]:
    """Parquet plus CSV for people. Returns the manifest entry."""
    frame = pd.DataFrame(rows)
    if "label_status" in frame and not set(frame["label_status"]) <= set(LABEL_STATUS):
        raise ValueError("unknown label status")
    if "label" in frame:
        frame["label"] = frame["label"].astype("Int64")
        if frame.loc[frame["label_status"] == "unresolved", "label"].notna().any():
            raise ValueError("an unresolved row carries a label")
    frame.insert(0, "dataset_version", DATASET_VERSION)
    directory.mkdir(parents=True, exist_ok=True)
    parquet = directory / f"{name}.parquet"
    frame.to_parquet(parquet, index=False)
    frame.to_csv(directory / f"{name}.csv", index=False, encoding="utf-8-sig")
    return {
        "file": parquet.name,
        "rows": len(frame),
        "sha256": hashlib.sha256(parquet.read_bytes()).hexdigest(),
        "columns": list(frame.columns),
        "label_status": dict(Counter(frame["label_status"])),
        "labels": {
            str(key): int(count)
            for key, count in frame["label"].value_counts(dropna=False).items()
        }
        if "label" in frame
        else {},
        "sources": dict(Counter(frame["source"])),
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
        **provenance,
    }
