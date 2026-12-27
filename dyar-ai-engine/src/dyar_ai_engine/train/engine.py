"""Phase 7 training: LOPO on development projects only."""

from __future__ import annotations

import hashlib
import json
import sys
from dataclasses import dataclass
from decimal import Decimal
from importlib.metadata import version
from pathlib import Path

from dyar_ai_engine.constants import __version__
from dyar_ai_engine.train.corpus import DATASET_ID, MARKER, synthetic_corpus
from dyar_ai_engine.train.coverage import catboost_justified
from dyar_ai_engine.train.estimators import predict_fold
from dyar_ai_engine.train.isolation import assert_no_holdout, development_rows
from dyar_ai_engine.train.metrics import classification_score, project_totals, regression_score
from dyar_ai_engine.train.persist import PersistResult, persist_run
from dyar_ai_engine.train.policy import POLICY_ID
from dyar_ai_engine.train.resources import inspect_resources
from dyar_ai_engine.train.select import simplest_useful
from dyar_ai_engine.train.split import lopo_folds
from dyar_ai_engine.train.types import (
    COMPLEXITY,
    SEED,
    EstimatorScore,
    FeatureRow,
    TaskId,
    TaskOutcome,
)

NON_MEASURABLE = frozenset({"electrical", "plumbing", "carpentry"})


@dataclass
class TrainingRun:
    outcomes: list[TaskOutcome]
    persist: PersistResult
    resources: dict[str, object]
    n_development_projects: int
    holdout_used: bool
    independent_real_projects: bool
    synthetic: bool
    catboost_used: bool
    catboost_skip_reason: str
    marker: str = MARKER


def run_synthetic_training(artifact_root: Path | None) -> TrainingRun:
    resources = inspect_resources()
    rows, holdout_id = synthetic_corpus()
    development = development_rows(rows, holdout_id=holdout_id)
    assert_no_holdout(development, holdout_id=holdout_id, where="run_synthetic_training")
    catboost_ok, catboost_reason = catboost_justified(development)
    outcomes = [
        _run_task("A", _task_a(development), holdout_id, catboost_ok),
        _run_task("B", _task_b(development), holdout_id, catboost_ok),
        _run_task("C", _task_c(development), holdout_id, catboost_ok),
        _run_task("D", _task_d(development), holdout_id, catboost_ok),
    ]
    selected = {item.task: item.selected for item in outcomes}
    metrics = _sanitized_metrics(outcomes)
    config = {
        "dataset_id": DATASET_ID,
        "policy_id": POLICY_ID,
        "seed": SEED,
        "split": "lopo",
        "nested_group_validation": True,
        "device": "cpu",
        "independent_real_projects": False,
        "python": sys.version.split()[0],
        "sklearn": version("scikit-learn"),
        "package": __version__,
    }
    persist = persist_run(
        artifact_root=artifact_root,
        selected=selected,
        config=config,
        metrics=metrics,
        models={"selected": selected, "seed": SEED, "synthetic": True},
    )
    n_projects = len({row.project_id for row in development})
    return TrainingRun(
        outcomes=outcomes,
        persist=persist,
        resources=resources,
        n_development_projects=n_projects,
        holdout_used=False,
        independent_real_projects=False,
        synthetic=True,
        catboost_used=catboost_ok,
        catboost_skip_reason=catboost_reason,
    )


def sanitized_payload(run: TrainingRun) -> dict[str, object]:
    return {
        "synthetic": True,
        "independent_real_projects": False,
        "holdout_unlocked": False,
        "holdout_used": run.holdout_used,
        "training": True,
        "n_development_projects": run.n_development_projects,
        "catboost_used": run.catboost_used,
        "catboost_skip_reason": run.catboost_skip_reason,
        "models_persisted": run.persist.persisted,
        "models_committed": False,
        "artifact_dest_present": run.persist.dest is not None,
        "persist_reason": run.persist.reason,
        "fingerprint": run.persist.fingerprint[:16],
        "seed": SEED,
        "device": "cpu",
        "resources": {
            "cpu": run.resources.get("cpu"),
            "mem_available_mb": run.resources.get("mem_available_mb"),
            "device": "cpu",
        },
        "tasks": {
            item.task: {
                "selected": item.selected,
                "n_projects": item.n_projects,
                "n_rows": item.n_rows,
                "metrics": _public_metrics(item),
            }
            for item in run.outcomes
        },
    }


def _task_a(rows: list[FeatureRow]) -> list[FeatureRow]:
    return rows


def _task_b(rows: list[FeatureRow]) -> list[FeatureRow]:
    return [row for row in rows if row.family in NON_MEASURABLE]


def _task_c(rows: list[FeatureRow]) -> list[FeatureRow]:
    return [row for row in rows if row.paired and row.deviation is not None]


def _task_d(rows: list[FeatureRow]) -> list[FeatureRow]:
    seen: dict[str, FeatureRow] = {}
    for row in rows:
        seen.setdefault(row.project_id, row)
    return list(seen.values())


def _run_task(
    task: TaskId, rows: list[FeatureRow], holdout_id: str, catboost_ok: bool
) -> TaskOutcome:
    names = [name for name in COMPLEXITY if name != "catboost" or catboost_ok]
    if task == "A":
        names = [name for name in names if name != "qty_per_area"]
    bags: dict[str, dict[str, list]] = {
        name: {"true": [], "pred": [], "unresolved": 0, "rows": [], "hats": []} for name in names
    }
    n_total = 0
    for train, test, _left in lopo_folds(rows, holdout_id=holdout_id):
        n_total += len(test)
        for name in names:
            preds = predict_fold(name, task, train, test, holdout_id=holdout_id)
            for row, (hat, unresolved) in zip(test, preds, strict=True):
                if unresolved:
                    bags[name]["unresolved"] += 1
                    continue
                label = _task_label(task, row)
                if label is None:
                    bags[name]["unresolved"] += 1
                    continue
                bags[name]["true"].append(label)
                bags[name]["pred"].append(hat)
                bags[name]["rows"].append(row)
                bags[name]["hats"].append(hat)
    scores = [_score(task, name, bags[name], n_total) for name in names]
    selected = simplest_useful(task, scores, catboost_used=catboost_ok)
    return TaskOutcome(
        task=task,
        n_projects=len({row.project_id for row in rows}),
        n_rows=len(rows),
        scores=scores,
        selected=selected,
        catboost_used=catboost_ok,
        catboost_skip_reason="" if catboost_ok else "insufficient project coverage",
        independent_real_projects=False,
    )


def _task_label(task: TaskId, row: FeatureRow) -> Decimal | None:
    if task == "A":
        return None if row.present is None else Decimal(row.present)
    if task == "B":
        return row.quantity
    if task == "C":
        return row.deviation
    return row.project_value


def _score(task: TaskId, name: str, bag: dict[str, list], n_total: int) -> EstimatorScore:
    unresolved = int(bag["unresolved"])
    if task == "A":
        y_true = [int(value) for value in bag["true"]]
        y_pred = [int(value) for value in bag["pred"]]
        score = classification_score(y_true, y_pred, unresolved=unresolved, n_total=n_total)
        score.name = name
        return score
    y_true = list(bag["true"])
    y_pred = list(bag["pred"])
    rows: list[FeatureRow] = bag["rows"]
    financial = None
    financial_hat = None
    if task == "B" and rows:
        financial = [
            (row.quantity or Decimal("0")) * (row.scoring_unit_rate or Decimal("0")) for row in rows
        ]
        financial_hat = [
            hat * (row.scoring_unit_rate or Decimal("0"))
            for row, hat in zip(rows, y_pred, strict=True)
        ]
    project_true = None
    project_hat = None
    if task == "D":
        project_true, project_hat = project_totals(rows, y_pred, attr="project_value")
    elif task == "B":
        project_true, project_hat = project_totals(rows, y_pred, attr="quantity")
    score = regression_score(
        y_true,
        y_pred,
        unresolved=unresolved,
        n_total=n_total,
        financial=financial,
        financial_hat=financial_hat,
        project_true=project_true,
        project_hat=project_hat,
    )
    score.name = name
    return score


def _public_metrics(outcome: TaskOutcome) -> dict[str, object]:
    chosen = next((item for item in outcome.scores if item.name == outcome.selected), None)
    if chosen is None:
        return {}
    payload = {
        "precision": _num(chosen.precision),
        "recall": _num(chosen.recall),
        "f1": _num(chosen.f1),
        "wape": _num(chosen.wape),
        "line_financial_wape": _num(chosen.line_financial_wape),
        "project_cost_wape": _num(chosen.project_cost_wape),
        "worst_project_wape": _num(chosen.worst_project_wape),
        "unresolved": _num(chosen.unresolved),
        "n_scored": chosen.n_scored,
    }
    if outcome.task != "D":
        payload["mae"] = _num(chosen.mae)
        payload["rmse"] = _num(chosen.rmse)
    return {key: value for key, value in payload.items() if value is not None}


def _num(value: Decimal | None) -> str | None:
    if value is None:
        return None
    return format(value, "f")


def _sanitized_metrics(outcomes: list[TaskOutcome]) -> dict[str, object]:
    return {
        item.task: {"selected": item.selected, **_public_metrics(item)} for item in outcomes
    }


def write_counts(run: TrainingRun, artifact_root: Path) -> Path:
    directory = artifact_root / "train" / "v1"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / "synthetic-counts.json"
    payload = sanitized_payload(run)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def config_hash(payload: dict[str, object]) -> str:
    encoded = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()
