"""Whole-project LOPO harness. Targets stay in the parent; strategies run isolated."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from collections.abc import Mapping
from dataclasses import asdict
from pathlib import Path

import pandas as pd

from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.etl.versions import etl_root, resolve_etl_version
from dyar_ai_engine.evaluation.errors import LeakageError, ProtocolError
from dyar_ai_engine.evaluation.fold import FoldData, ProjectDocuments, tables_dir
from dyar_ai_engine.evaluation.guards import (
    SharedArtifact,
    admit_artifact,
    arm_locked_folder_tripwire,
    check_duplicate_projects,
    check_predicted_keys,
    check_prices_as_of,
    check_project_folders,
    check_split,
    materialize_tables,
)
from dyar_ai_engine.evaluation.identity import IdentityMap
from dyar_ai_engine.evaluation.isolation import run_isolated
from dyar_ai_engine.evaluation.metrics import aggregate, score_project
from dyar_ai_engine.evaluation.protocol import PROTOCOL_VERSION, assert_frozen
from dyar_ai_engine.evaluation.reconcile import reconcile_project
from dyar_ai_engine.evaluation.strategies import Experiment, Factory, builtin_experiments
from dyar_ai_engine.evaluation.targets import (
    LEGACY_RULE,
    ProjectTargets,
    fingerprint,
    load_targets,
)
from dyar_ai_engine.mvp.development import collect_development_projects, require_holdout_id
from dyar_ai_engine.mvp.evaluate import _inputs, actual_rows, load_price_map, score_run
from dyar_ai_engine.mvp.predict import PredictRun

DATASET_ID = "drive-real"
GRANDFATHERED = (
    SharedArtifact("external/extra_synonyms.json", "external", grandfathered=True),
    SharedArtifact("external/family_ridge.joblib", "external", grandfathered=True),
    SharedArtifact("external/qty_factors.json", "external", grandfathered=True),
    SharedArtifact("finance/billed_rates.parquet", "project_table", grandfathered=True),
    SharedArtifact("mvp/vision-semantic-cache", "inputs_only", grandfathered=True),
)


def run_experiment(
    code: str,
    *,
    data_root: Path,
    artifact_root: Path,
    drive_folder_id: str,
    train_version: str,
    target_version: str,
    identity: IdentityMap | None = None,
    out_dir: Path | None = None,
    plugin: Experiment | None = None,
    target_rule: str = "contracted",
    align_training: bool = True,
) -> dict[str, object]:
    protocol_hash = assert_frozen()
    identity = identity or IdentityMap()
    train_version = resolve_etl_version(train_version)
    target_version = resolve_etl_version(target_version)
    experiment = plugin or builtin_experiments()[code]
    if experiment.factory is None:
        return _unavailable(experiment, train_version, target_version, protocol_hash)

    locked_id = require_holdout_id(artifact_root)
    lock = load_holdout_lock(artifact_root) or {}
    development = [str(item) for item in lock.get("development_anon_ids") or ()]
    tree = _tree(data_root, drive_folder_id)
    locked_folder = check_project_folders(
        tree, dataset_id=DATASET_ID, locked_id=locked_id, development_ids=development
    )
    if locked_folder is not None:
        arm_locked_folder_tripwire(locked_folder)

    records = {
        record.anon_id: record
        for record in collect_development_projects(data_root, drive_folder_id, locked_id)
    }
    if set(records) != set(development):
        raise LeakageError("the data root does not contain exactly the development projects")

    rule = "contracted" if target_rule == "latest_sheet" else target_rule
    targets = load_targets(artifact_root, etl_version=target_version, rule=rule)  # type: ignore[arg-type]
    other_rule = "contracted_or_billed" if rule == "contracted" else "contracted"
    other_targets = load_targets(artifact_root, etl_version=target_version, rule=other_rule)  # type: ignore[arg-type]
    legacy_targets = load_targets(artifact_root, etl_version=target_version, rule=LEGACY_RULE)
    _refuse_locked_rows(artifact_root, train_version, locked_id)
    _refuse_locked_rows(artifact_root, target_version, locked_id)
    hashes = {anon: [item.sha256 for item in record.files] for anon, record in records.items()}
    duplicates = check_duplicate_projects(targets, hashes)
    documents = {anon: _documents(record) for anon, record in records.items()}
    prices = pd.read_parquet(etl_root(artifact_root, train_version) / "price_history.parquet")
    price_guard = check_prices_as_of(prices, cutoff=None)

    work = Path(out_dir or (artifact_root / "evaluation" / experiment.code / target_version))
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)

    folds: dict[str, dict[str, object]] = {}
    original: dict[str, dict[str, object]] = {}
    legacy_folds: dict[str, dict[str, object]] = {}
    seconds = 0.0
    peak = 0
    isolation = ""
    for evaluated in sorted(records):
        train_ids = tuple(item for item in sorted(records) if item != evaluated)
        check_split(train_ids, evaluated, locked_id=locked_id)
        fold_root = work / "folds" / evaluated
        fold_documents = _build_fold(
            fold_root,
            artifact_root=artifact_root,
            train_version=train_version,
            excluded={evaluated, locked_id},
            evaluated=evaluated,
            locked_id=locked_id,
            documents=documents,
            target_rule=rule if align_training else "",
        )
        history_keys = _history_keys(fold_root, train_version)
        fold = FoldData(
            project_id=evaluated,
            train_ids=train_ids,
            artifact_root=fold_root,
            documents=fold_documents[evaluated],
            train_documents={key: fold_documents[key] for key in train_ids},
            identity_entries=identity.restricted(history_keys),
            etl_version=train_version,
            target_rule=rule,  # type: ignore[arg-type]
        )
        isolated_env = {"DYAR_ETL_VERSION": train_version}
        isolated_read = [fold_root]
        supervised_dir = os.environ.get("DYAR_SUPERVISED_DIR", "").strip()
        if supervised_dir:
            isolated_env["DYAR_SUPERVISED_DIR"] = supervised_dir
            isolated_read.append(Path(supervised_dir))
        isolated = run_isolated(
            _fit_predict,
            (experiment.factory, fold),
            read=isolated_read,
            write=[fold_root],
            forbidden=[artifact_root, data_root, *([locked_folder] if locked_folder else [])],
            env=isolated_env,
        )
        result = isolated.value
        check_predicted_keys(
            {line.item_code for line in result.lines},
            {item.key for item in targets[evaluated].items},
            history_keys,
        )
        folds[evaluated] = score_project(result, targets[evaluated], identity)
        folds[evaluated]["other_rule"] = score_project(result, other_targets[evaluated], identity)
        original[evaluated] = score_project(result, targets[evaluated], IdentityMap())
        folds[evaluated]["certificate"] = reconcile_project(
            result,
            artifact_root=artifact_root,
            project_id=evaluated,
            etl_version=target_version,
        )
        folds[evaluated]["runtime"] = {
            "seconds": isolated.seconds,
            "peak_memory_mb": isolated.peak_memory_mb,
            "isolation": isolated.isolation,
        }
        legacy_folds[evaluated] = _legacy_score(result, artifact_root, evaluated, target_version)
        seconds += isolated.seconds
        peak = max(peak, isolated.peak_memory_mb or 0)
        isolation = isolated.isolation
        (work / "predictions").mkdir(exist_ok=True)
        (work / "predictions" / f"{evaluated}.json").write_text(
            result.model_dump_json(indent=2) + "\n", encoding="utf-8"
        )

    payload = {
        "protocol_version": PROTOCOL_VERSION,
        "protocol_hash": protocol_hash,
        "commit": _commit(),
        "experiment": experiment.code,
        "name": experiment.name,
        "train_version": train_version,
        "target_version": target_version,
        "target_rule": rule,
        "other_rule": other_rule,
        "legacy_rule": LEGACY_RULE,
        "target_fingerprint": fingerprint(
            targets,
            etl_version=target_version,
            rule=rule,  # type: ignore[arg-type]
        ),
        "other_fingerprint": fingerprint(
            other_targets,
            etl_version=target_version,
            rule=other_rule,  # type: ignore[arg-type]
        ),
        "other": aggregate(
            {project: row["other_rule"] for project, row in folds.items()}  # type: ignore[misc]
        ),
        "legacy_fingerprint": fingerprint(
            legacy_targets, etl_version=target_version, rule=LEGACY_RULE
        ),
        "identity": identity.name,
        "identity_fingerprint": identity.fingerprint,
        "projects": sorted(records),
        "n_identities": {
            "original": _identity_count(targets, IdentityMap()),
            "mapped": _identity_count(targets, identity),
        },
        "duplicates": duplicates,
        "prices": price_guard,
        "layout_knowledge_leak": True,
        "undated_prices": True,
        "mapped": aggregate(folds),
        "original": aggregate(original),
        "legacy": _legacy_macro(legacy_folds),
        "folds": folds,
        "legacy_folds": legacy_folds,
        "runtime": {"seconds": round(seconds, 3), "peak_memory_mb": peak, "isolation": isolation},
        "references": reference_points(targets, artifact_root, train_version),
    }
    (work / "result.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n", encoding="utf-8"
    )
    return payload


def reference_points(
    targets: Mapping[str, ProjectTargets], artifact_root: Path, train_version: str
) -> dict[str, object]:
    contracted = pd.read_parquet(
        etl_root(artifact_root, train_version) / "contracted_quantities.parquet"
    )
    by_project = {
        anon: set(frame["catalog_key"].astype(str)) for anon, frame in contracted.groupby("anon_id")
    }
    listed_ceiling = []
    required_ceiling = []
    for project, value in targets.items():
        history = set().union(*(keys for anon, keys in by_project.items() if anon != project))
        listed = {item.key for item in value.items}
        required = {item.key for item in value.items if item.status == "required"}
        listed_ceiling.append(len(listed & history) / len(listed) if listed else 0.0)
        required_ceiling.append(len(required & history) / len(required) if required else 0.0)
    return {
        "listed_recall_ceiling": sum(listed_ceiling) / len(listed_ceiling),
        "required_recall_ceiling": sum(required_ceiling) / len(required_ceiling),
        "note": "items that occur in no training project cannot be recalled from history",
    }


def _fit_predict(factory: Factory, fold: FoldData):
    strategy = factory()
    strategy.fit(fold)
    return strategy.predict(fold)


def _build_fold(
    fold_root: Path,
    *,
    artifact_root: Path,
    train_version: str,
    excluded: set[str],
    evaluated: str,
    locked_id: str,
    documents: Mapping[str, ProjectDocuments],
    target_rule: str = "contracted",
) -> dict[str, ProjectDocuments]:
    tables = tables_dir(train_version)
    materialize_tables(artifact_root / tables, fold_root / tables, excluded=excluded)
    if target_rule:
        _keep_training_targets(fold_root, train_version, target_rule)
    for artifact in GRANDFATHERED:
        source = artifact_root / artifact.path
        if source.exists():
            admit_artifact(
                artifact,
                source_root=artifact_root,
                fold_root=fold_root,
                evaluated=evaluated,
                locked_id=locked_id,
            )
    inputs = fold_root / "inputs"
    inputs.mkdir(parents=True, exist_ok=True)
    return {anon: _copy_documents(docs, inputs / anon) for anon, docs in documents.items()}


def _keep_training_targets(fold_root: Path, version: str, rule: str) -> None:
    """Training rows follow the same target rule that will be scored."""
    targets = load_targets(fold_root, etl_version=version, rule=rule)  # type: ignore[arg-type]
    allowed = {
        (project_id, item.key)
        for project_id, project in targets.items()
        for item in project.items
        if item.status == "required"
    }
    path = fold_root / tables_dir(version) / "contracted_quantities.parquet"
    frame = pd.read_parquet(path)
    keep = [
        (str(anon), str(key)) in allowed
        for anon, key in zip(frame["anon_id"], frame["catalog_key"], strict=True)
    ]
    frame.loc[keep].to_parquet(path, index=False)


def _copy_documents(docs: ProjectDocuments, destination: Path) -> ProjectDocuments:
    destination.mkdir(parents=True, exist_ok=True)

    def _copy(path: Path | None) -> Path | None:
        if path is None:
            return None
        target = destination / path.name
        shutil.copyfile(path, target)
        return target

    return ProjectDocuments(
        drawing=_copy(docs.drawing),
        design=_copy(docs.design),
        info=_copy(docs.info),
        pdfs=tuple(path for path in (_copy(item) for item in docs.pdfs) if path is not None),
    )


def _documents(record) -> ProjectDocuments:
    drawing, design, info = _inputs(record)
    pdfs = tuple(item.path for item in record.files if item.path.suffix.lower() == ".pdf")
    return ProjectDocuments(drawing=drawing, design=design, info=info, pdfs=pdfs)


def _history_keys(fold_root: Path, version: str) -> set[str]:
    frame = pd.read_parquet(fold_root / tables_dir(version) / "contracted_quantities.parquet")
    return set(frame["catalog_key"].astype(str))


def _legacy_score(result, artifact_root: Path, anon_id: str, version: str) -> dict[str, object]:
    run = PredictRun(result=result, directory=artifact_root, files={})
    metrics = score_run(
        run,
        actual_rows(artifact_root, anon_id, version),
        required_only=True,
        price_map=load_price_map(artifact_root, version),
        anon_id=anon_id,
    )
    return asdict(metrics)


def _legacy_macro(folds: Mapping[str, Mapping[str, object]]) -> dict[str, object]:
    rows = list(folds.values())
    names = (
        "precision",
        "recall",
        "f1",
        "quantity_wape",
        "quantity_coverage",
        "comparable_cost_wape",
    )
    out = {}
    for name in names:
        values = [float(row[name]) for row in rows if row.get(name) is not None]
        out[name] = round(sum(values) / len(values), 4) if values else None
    matched = sum(int(row["matched"]) for row in rows)
    predicted = sum(int(row["predicted_items"]) for row in rows)
    actual = sum(int(row["actual_items"]) for row in rows)
    out["micro"] = {"matched": matched, "predicted": predicted, "actual": actual}
    units: dict[str, list[float]] = {}
    for row in rows:
        for unit, value in dict(row.get("wape_by_unit") or {}).items():
            units.setdefault(unit, []).append(float(value))
    out["wape_by_unit"] = {
        unit: round(sum(values) / len(values), 4) for unit, values in sorted(units.items())
    }
    return out


def _identity_count(targets: Mapping[str, ProjectTargets], identity: IdentityMap) -> int:
    return len({identity.of(item.key) for project in targets.values() for item in project.items})


def _refuse_locked_rows(artifact_root: Path, version: str, locked_id: str) -> None:
    root = etl_root(artifact_root, version)
    for path in root.glob("*.parquet"):
        frame = pd.read_parquet(path)
        if "anon_id" not in frame.columns or not (frame["anon_id"] == locked_id).any():
            continue
        # The projects table may name the locked id. Target and document tables may not.
        if path.name != "projects.parquet":
            raise LeakageError(f"{path.name} contains the locked project")


def _tree(data_root: Path, drive_folder_id: str) -> Path:
    from dyar_ai_engine.drive.sync import dataset_tree_root

    return dataset_tree_root(data_root, drive_folder_id)


def _unavailable(
    experiment: Experiment, train: str, targets: str, protocol_hash: str
) -> dict[str, object]:
    return {
        "protocol_version": PROTOCOL_VERSION,
        "protocol_hash": protocol_hash,
        "experiment": experiment.code,
        "name": experiment.name,
        "available": False,
        "reason": experiment.unavailable,
        "train_version": train,
        "target_version": targets,
    }


def _commit() -> str:
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "HEAD"], text=True, stderr=subprocess.DEVNULL
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def load_plugin(module: str) -> Experiment:
    loaded = __import__(module, fromlist=["experiment"])
    experiment = getattr(loaded, "experiment", None)
    if not isinstance(experiment, Experiment):
        raise ProtocolError("a plugin must export evaluation.strategies.Experiment as experiment")
    return experiment
