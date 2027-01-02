"""Build the mapping, the reason breakdown and the evidence tables."""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from decimal import Decimal
from pathlib import Path

import numpy as np

from dyar_ai_engine.canonical.apply import map_path, source_items
from dyar_ai_engine.canonical.evaluate import (
    coarseness_check,
    project_keys,
    restrict_keys,
    review_headroom,
    selection_f1,
    unmatched,
)
from dyar_ai_engine.canonical.mapping import (
    EMBEDDING_CANDIDATE,
    IdentityMap,
    Pair,
    SourceItem,
    best_pairs,
    build_identity_map,
    compare_all,
    states,
)
from dyar_ai_engine.canonical.projects import (
    development_ids,
    read_catalog,
    read_table,
    write_json,
)
from dyar_ai_engine.etl.versions import resolve_etl_version

VECTORS = Path("canonical") / "embeddings.npz"

# Why an identity has no exact counterpart, from its strongest relation to another project.
REASON_GROUP = {
    "same_text_after_normalization": "spelling_or_format",
    "same_words_different_order": "spelling_or_format",
    "same_words_different_affixes": "spelling_or_format",
    "synonyms": "synonyms",
    "one_description_adds_detail": "equivalent_description_unconfirmed",
    "similar_wording": "equivalent_description_unconfirmed",
    "similar_meaning_embedding_only": "equivalent_description_unconfirmed",
    "same_text_unit_not_stated": "unit_difference",
    "different_unit": "unit_difference",
    "different_dimension_or_number": "dimension_or_size",
    "different_material": "material_or_specification",
    "different_code_or_brand": "material_or_specification",
}
SCOPE = "scope_location_or_object"


def reason_group(reason: str) -> str:
    return REASON_GROUP.get(reason, SCOPE)


def explain_unmatched(items: Sequence[SourceItem], pairs: Sequence[Pair]) -> dict[str, str]:
    """One reason for each identity that only a single project has."""
    across = best_pairs(items, pairs, other_project=True)
    anywhere = best_pairs(items, pairs, other_project=False)
    out = {}
    for item in items:
        if len(item.projects) != 1:
            continue
        key = item.catalog_key
        if key in across:
            out[key] = reason_group(across[key].reason)
        elif key in anywhere and anywhere[key].relation != "distinct_specification":
            out[key] = "duplicate_inside_own_project"
        else:
            out[key] = "no_counterpart_found"
    return out


def load_items(artifact_root: Path) -> tuple[list[SourceItem], dict[str, set[str]]]:
    contracted = read_table(artifact_root, "contracted_quantities", development_ids(artifact_root))
    return source_items(contracted, read_catalog(artifact_root, contracted)), project_keys(
        contracted
    )


def embed_items(artifact_root: Path) -> Path:
    from dyar_ai_engine.canonical.embed import MODEL_ID, MODEL_REVISION, embed

    items, _ = load_items(artifact_root)
    vectors = embed([item.features.text for item in items])
    path = Path(artifact_root) / VECTORS
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        path,
        keys=np.array([item.catalog_key for item in items]),
        vectors=vectors.astype(np.float32),
        model=np.array([MODEL_ID, MODEL_REVISION]),
    )
    return path


def load_cosine(artifact_root: Path, keys: set[str]) -> dict[tuple[str, str], float] | None:
    from dyar_ai_engine.canonical.embed import cosine_pairs

    path = Path(artifact_root) / VECTORS
    if not path.is_file():
        return None
    with np.load(path) as stored:
        names = [str(key) for key in stored["keys"]]
        vectors = stored["vectors"]
    if set(names) != keys:
        raise ValueError("embeddings do not cover the current catalog; run embed again")
    return cosine_pairs(names, vectors, minimum=EMBEDDING_CANDIDATE)


def build(
    artifact_root: Path,
    *,
    decisions: dict | None = None,
    evidence_path: Path | None = None,
) -> tuple[IdentityMap, list[Pair], dict[str, object]]:
    """Write the identity map and a text-free summary. Decisions come from `review`."""
    from dyar_ai_engine.canonical.billing import (
        load_evidence,
        occurrence_status,
        real_amount_keys,
        status_counts,
        unmatched_by_status,
    )
    from dyar_ai_engine.canonical.review import line_values, resolve_approvals, review_pairs

    items, keys = load_items(artifact_root)
    ids = development_ids(artifact_root)
    contracted = read_table(artifact_root, "contracted_quantities", ids)
    evidence = load_evidence(evidence_path, ids) if evidence_path is not None else None
    status = occurrence_status(contracted, evidence) if evidence is not None else None
    billed = _billed_quantities(evidence) if evidence is not None else None
    values = line_values(
        contracted,
        read_table(artifact_root, "price_history", ids),
        billed,
    )
    real = real_amount_keys(contracted, status, evidence) if status and evidence else None
    cosine = load_cosine(artifact_root, {item.catalog_key for item in items})
    pairs = compare_all(items, cosine)
    approved, refused = resolve_approvals(pairs, decisions or {})
    identity = build_identity_map(items, approved=approved, decisions=decisions)
    identity.save(map_path(artifact_root))
    state = states(items, pairs)
    reasons = explain_unmatched(items, pairs)
    single = {item.catalog_key for item in items if len(item.projects) == 1}
    recovered = single & {
        key
        for pair in pairs
        if pair.relation == "confirmed_equivalent"
        for key in (pair.left, pair.right)
    }
    summary: dict[str, object] = {
        "versions": {
            "mapping": identity.version,
            "normalization": identity.normalization_version,
            "lexicon": identity.lexicon_version,
        },
        "etl_version": resolve_etl_version(),
        "projects": len(identity.built_from),
        "embeddings_used": cosine is not None,
        "states_all_identities": dict(Counter(state.values())),
        "states_unmatched_identities": dict(Counter(state[key] for key in single)),
        "reasons_unmatched": dict(Counter(reasons.values())),
        "pairs": {
            f"{relation} / {reason}": count
            for (relation, reason), count in Counter(
                (pair.relation, pair.reason) for pair in pairs
            ).most_common()
        },
        "unmatched_without_unit": sum(
            1 for item in items if item.catalog_key in single and not item.features.unit
        ),
        "unmatched_joined_by_confirmed_rules": len(recovered),
        "owner_approved_pairs": len(approved),
        "owner_approvals_refused": refused,
        "coarseness": coarseness_check(items, keys, identity),
        "review_headroom": review_headroom(
            items, keys, pairs, review_pairs(items, pairs, values, real=real)
        ),
    }
    if status is not None:
        kept = {
            (anon, key)
            for (anon, key), name in status.items()
            if name in {"contracted", "billed_without_contracted_quantity"}
        }
        restricted = restrict_keys(keys, kept)
        new = restrict_keys(
            {anon: {identity.resolve(key) for key in row} for anon, row in keys.items()},
            {(anon, identity.resolve(key)) for anon, key in kept},
        )
        summary["billing"] = {
            "occurrences": status_counts(status),
            "unmatched": unmatched_by_status(contracted, status),
            "listed_unmatched": unmatched(keys),
            "contracted_or_billed_occurrences": len(kept),
            "contracted_or_billed_unmatched_before": unmatched(restricted),
            "contracted_or_billed_unmatched_after": unmatched(new),
            "contracted_or_billed_selection_f1_before": round(selection_f1(restricted), 4),
            "contracted_or_billed_selection_f1_after": round(selection_f1(new), 4),
        }
    summary["reasons_by_state"] = {
        f"{reason} / {where}": count
        for (reason, where), count in sorted(
            Counter((reasons[key], state[key]) for key in single).items()
        )
    }
    write_json(Path(artifact_root) / "canonical" / "summary.json", summary)
    return identity, pairs, summary


def _billed_quantities(
    evidence: dict[tuple[str, str], dict[str, str]],
) -> dict[tuple[str, str], Decimal]:
    from decimal import Decimal, InvalidOperation

    found: dict[tuple[str, str], Decimal] = {}
    for pair, row in evidence.items():
        raw = row.get("billed_quantity", "")
        if not raw:
            continue
        try:
            found[pair] = Decimal(raw)
        except InvalidOperation:
            continue
    return found
