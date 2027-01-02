"""Honest evaluation of an identity map: same folds, old and new targets, label-coarseness checks.

Changing identities changes the targets, so every arm is reported in both label spaces.
"""

from __future__ import annotations

import random
from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import asdict
from decimal import Decimal
from pathlib import Path
from statistics import mean

import pandas as pd

from dyar_ai_engine.canonical.apply import (
    canonicalize_contracted,
    canonicalize_prices,
    representatives,
    source_items,
)
from dyar_ai_engine.canonical.mapping import IdentityMap, Pair, SourceItem, build_identity_map
from dyar_ai_engine.canonical.projects import (
    development_ids,
    development_records,
    read_catalog,
    read_table,
)
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.etl.versions import resolve_etl_version
from dyar_ai_engine.mvp.development import require_holdout_id
from dyar_ai_engine.mvp.evaluate import _inputs, _macro, _micro, load_price_map, score_run
from dyar_ai_engine.mvp.predict import CANONICAL_PIPELINE, PredictRun, run_predict

DEFAULT = "v1sel_v2qty"
ARMS = (
    "default_old_targets",
    "default_new_targets",
    "canonical_old_targets",
    "canonical_new_targets",
    "canonical_new_targets_held_out_excluded",
)


def project_keys(contracted: pd.DataFrame) -> dict[str, set[str]]:
    return {
        str(anon): set(rows.astype(str))
        for anon, rows in contracted.groupby("anon_id")["catalog_key"]
    }


def unmatched(keys: dict[str, set[str]]) -> int:
    """Actual occurrences whose identity no other project has."""
    counts = Counter(key for row in keys.values() for key in row)
    return sum(1 for row in keys.values() for key in row if counts[key] == 1)


def restrict_keys(
    keys: dict[str, set[str]], kept: set[tuple[str, str]]
) -> dict[str, set[str]]:
    """Drop occurrences the target rule does not count. Training and targets use the same rule."""
    return {anon: {key for key in row if (anon, key) in kept} for anon, row in keys.items()}


def restrict_rows(
    rows: list[dict[str, object]], anon: str, kept: set[tuple[str, str]] | None
) -> list[dict[str, object]]:
    if kept is None:
        return rows
    return [row for row in rows if (anon, str(row["catalog_key"])) in kept]


def selection_f1(keys: dict[str, set[str]], *, min_projects: int = 2) -> float:
    """Macro F1 of the default frequent-item selection, straight from project item sets."""
    scores = []
    for anon, actual in keys.items():
        counts = Counter(key for other, row in keys.items() if other != anon for key in row)
        predicted = {key for key, count in counts.items() if count >= min_projects}
        hit = len(predicted & actual)
        scores.append(2 * hit / (len(predicted) + len(actual)) if predicted or actual else 0.0)
    return mean(scores)


def relabel(keys: dict[str, set[str]], canonical: dict[str, str]) -> dict[str, set[str]]:
    return {anon: {canonical.get(key, key) for key in row} for anon, row in keys.items()}


def merged_labels(pairs: Iterable[tuple[str, str]]) -> dict[str, str]:
    parent: dict[str, str] = {}

    def _root(key: str) -> str:
        parent.setdefault(key, key)
        while parent[key] != key:
            key = parent[key]
        return key

    for left, right in pairs:
        a, b = sorted((_root(left), _root(right)))
        parent[b] = a
    return {key: _root(key) for key in parent}


def random_merge_control(
    items: Sequence[SourceItem],
    keys: dict[str, set[str]],
    merges: int,
    *,
    draws: int = 500,
    seed: int = 7,
) -> dict[str, float]:
    """F1 when the same number of unrelated pairs is merged (same unit, different projects).

    This is the score that coarser labels alone would buy.
    """
    rng = random.Random(seed)
    by_unit: dict[str, list[SourceItem]] = defaultdict(list)
    for item in items:
        by_unit[item.features.unit].append(item)
    pool = [
        (left, right)
        for rows in by_unit.values()
        for index, left in enumerate(rows)
        for right in rows[index + 1 :]
        if left.projects != right.projects
    ]
    if not pool or not merges:
        return {"draws": 0, "merges": merges}
    scores = []
    for _ in range(draws):
        chosen = rng.sample(pool, min(merges, len(pool)))
        labels = merged_labels((left.catalog_key, right.catalog_key) for left, right in chosen)
        scores.append(selection_f1(relabel(keys, labels)))
    scores.sort()
    return {
        "draws": draws,
        "merges": merges,
        "f1_mean": round(mean(scores), 4),
        "f1_p95": round(scores[int(0.95 * (len(scores) - 1))], 4),
    }


def coarseness_check(
    items: Sequence[SourceItem], keys: dict[str, set[str]], identity: IdentityMap
) -> dict[str, object]:
    rows = {item.catalog_key: item for item in items}
    groups = identity.merged_groups
    differing = sum(
        1
        for members in groups.values()
        if len({(rows[key].features.text, rows[key].features.unit) for key in members}) > 1
    )
    within = sum(
        1
        for members in groups.values()
        if any(len(set(members) & row) > 1 for row in keys.values())
    )
    merges = len(identity.canonical) - len(set(identity.canonical.values()))
    new = relabel(keys, identity.canonical)
    return {
        "identities_before": len(identity.canonical),
        "identities_after": len(set(identity.canonical.values())),
        "merged_groups": len(groups),
        "groups_joining_different_text_or_unit": differing,
        "groups_merging_lines_inside_one_project": within,
        "occurrences_before": sum(map(len, keys.values())),
        "occurrences_after": sum(map(len, new.values())),
        "unmatched_before": unmatched(keys),
        "unmatched_after": unmatched(new),
        "selection_f1_before": round(selection_f1(keys), 4),
        "selection_f1_after": round(selection_f1(new), 4),
        "random_merge_control": random_merge_control(items, keys, merges),
    }


def fold_safe_f1(
    items: Sequence[SourceItem],
    keys: dict[str, set[str]],
    approved: Sequence[tuple[str, str]],
) -> float:
    """Selection F1 when each fold may only use approvals that do not rest on its own wording."""
    scores = []
    for anon in keys:
        labels = build_identity_map(items, approved=approved, held_out=anon).canonical
        new = relabel(keys, labels)
        counts = Counter(key for other, row in new.items() if other != anon for key in row)
        predicted = {key for key, count in counts.items() if count >= 2}
        hit = len(predicted & new[anon])
        scores.append(2 * hit / (len(predicted) + len(new[anon])) if predicted else 0.0)
    return mean(scores)


def review_headroom(
    items: Sequence[SourceItem],
    keys: dict[str, set[str]],
    pairs: Sequence[Pair],
    shown: Sequence[Pair],
) -> dict[str, object]:
    """Diagnostic ceiling: what if the owner accepted every candidate. Never a result."""
    from dyar_ai_engine.canonical.review import resolve_approvals

    def _ceiling(candidates: Sequence[Pair]) -> dict[str, object]:
        approved, refused = resolve_approvals(
            pairs, {pair.pair_id: "same" for pair in candidates}
        )
        ceiling = build_identity_map(items, approved=approved)
        new = relabel(keys, ceiling.canonical)
        merges = len(ceiling.canonical) - len(set(ceiling.canonical.values()))
        return {
            "pairs_accepted": len(approved),
            "pairs_refused_for_joining_distinct_items": len(refused),
            "identities": len(set(ceiling.canonical.values())),
            "unmatched": unmatched(new),
            "selection_f1": round(selection_f1(new), 4),
            "selection_f1_held_out_wording_excluded": round(
                fold_safe_f1(items, keys, approved), 4
            ),
            "largest_group": max(map(len, ceiling.merged_groups.values()), default=1),
            "random_merge_control": random_merge_control(items, keys, merges, draws=200),
        }

    return {
        "note": "assumes every unreviewed candidate is right; upper bound, never a result",
        "all_candidates": _ceiling([p for p in pairs if p.relation == "candidate_review"]),
        "review_workbook_rows_only": _ceiling(shown),
    }


def _relabelled(run: PredictRun, labels: dict[str, str]) -> PredictRun:
    """Same predictions under other labels. The first line wins when two labels meet."""
    seen: dict[str, object] = {}
    for line in run.result.lines:
        code = labels.get(line.item_code, line.item_code)
        seen.setdefault(code, line.model_copy(update={"item_code": code}))
    result = run.result.model_copy(update={"lines": list(seen.values())})
    return PredictRun(result=result, directory=run.directory, files={})


def _target(contracted: pd.DataFrame, prices: pd.DataFrame, anon: str, identity: IdentityMap):
    mine = contracted[contracted["anon_id"] == anon]
    paid = canonicalize_prices(prices[prices["anon_id"] == anon], identity, mine)
    paid = paid[paid["amount.presence"].astype(str) == "present"]
    rates = {
        (anon, str(row["catalog_key"])): Decimal(str(row["amount.value"]))
        for row in paid.to_dict("records")
        if row["amount.value"] not in (None, "")
    }
    return canonicalize_contracted(mine, identity).to_dict("records"), rates


def run_evaluation(
    *,
    data_root: Path,
    artifact_root: Path,
    drive_folder_id: str,
    identity: IdentityMap,
    approved: Sequence[tuple[str, str]] = (),
    kept: set[tuple[str, str]] | None = None,
    target_rule: str = "every_listed_item",
) -> dict[str, object]:
    """Five arms on the eight folds. The last one rebuilds the map without the held-out project."""
    holdout_id = require_holdout_id(artifact_root)
    ids = development_ids(artifact_root)
    contracted = read_table(artifact_root, "contracted_quantities", ids)
    prices = read_table(artifact_root, "price_history", ids)
    catalog = read_catalog(artifact_root, contracted)
    old_rates = load_price_map(artifact_root)
    items = source_items(contracted, catalog)
    records = development_records(
        dataset_tree_root(data_root, drive_folder_id), artifact_root, ids
    )
    folds: list[dict[str, object]] = []
    micro: dict[str, Counter[str]] = {name: Counter() for name in ARMS}
    influence: list[dict[str, object]] = []
    for record in records:
        anon = record.anon_id
        drawing, design, info = _inputs(record)
        training = contracted[contracted["anon_id"] != anon]
        training_items = source_items(training, catalog)
        fold_map = build_identity_map(training_items, approved=approved, held_out=anon)
        # Held-out rows are labelled one by one with the map frozen on the other seven projects.
        own = build_identity_map(items, approved=approved, held_out=anon)
        changed = [key for key in fold_map.canonical if fold_map.resolve(key) != own.resolve(key)]
        if changed:
            raise RuntimeError("held-out text changed a training identity")
        influence.append(
            {
                "anon_prefix": anon[:9],
                "training_identities_changed_by_held_out_text": len(changed),
                "identities_differing_from_all_project_map": sum(
                    own.resolve(key) != identity.resolve(key) for key in own.canonical
                ),
            }
        )

        def _run(name: str, tag: str, used: IdentityMap | None, anon: str = anon,
                 inputs: tuple = (drawing, design, info)) -> PredictRun:
            return run_predict(
                artifact_root=artifact_root,
                drawing=inputs[0],
                design=inputs[1],
                info=inputs[2],
                exclude_anon_id=anon,
                holdout_anon_id=holdout_id,
                pipeline=name,
                run_id=f"canonical-{tag}-{anon[5:9]}",
                emit_excel=False,
                identity=used,
            )

        default = _run(DEFAULT, "default", None)
        full = _run(CANONICAL_PIPELINE, "all", identity)
        strict = _run(CANONICAL_PIPELINE, "fold", fold_map)
        source = contracted
        if kept is not None:
            source = contracted[
                [
                    (str(row.anon_id), str(row.catalog_key)) in kept
                    for row in contracted.itertuples(index=False)
                ]
            ]
        mine = source[source["anon_id"] == anon]
        old_rows = mine.to_dict("records")
        new_rows, new_rates = _target(source, prices, anon, identity)
        fold_rows, fold_rates = _target(source, prices, anon, own)
        arms = {
            "default_old_targets": (default, old_rows, old_rates),
            "default_new_targets": (_relabelled(default, identity.canonical), new_rows, new_rates),
            "canonical_old_targets": (
                _relabelled(full, representatives(training, identity)), old_rows, old_rates,
            ),
            "canonical_new_targets": (full, new_rows, new_rates),
            "canonical_new_targets_held_out_excluded": (strict, fold_rows, fold_rates),
        }
        fold: dict[str, object] = {"anon_prefix": anon[:9]}
        for name, (run, rows, rates) in arms.items():
            metrics = score_run(run, rows, required_only=True, price_map=rates, anon_id=anon)
            fold[name] = asdict(metrics)
            micro[name].update(
                matched=metrics.matched,
                predicted=metrics.predicted_items,
                actual=metrics.actual_items,
            )
        folds.append(fold)
    return {
        "holdout_sealed": True,
        "etl_version": resolve_etl_version(),
        "target_rule": target_rule,
        "projects_selected_by": "explicit development list",
        "n_projects": len(folds),
        "macro": {
            name: {
                **row,
                "quantity_coverage": round(
                    mean(float(fold[name]["quantity_coverage"] or 0) for fold in folds), 4
                ),
            }
            for name, row in _macro(folds, ARMS).items()
        },
        "micro": {name: _micro(counts) for name, counts in micro.items()},
        "arithmetic_ok": all(fold[name]["arithmetic_ok"] for fold in folds for name in ARMS),
        "held_out_influence": influence,
        "projects": folds,
    }
