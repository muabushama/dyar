"""DYAR supervised LOPO training on eligible contracted targets. CPU only. Holdout stays locked."""

from __future__ import annotations

import hashlib
import json
import math
import shutil
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from statistics import median

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.preprocessing import StandardScaler

from dyar_ai_engine.etl.taxonomy import normalize_description, normalize_unit
from dyar_ai_engine.evaluation.fold import tables_dir
from dyar_ai_engine.evaluation.guards import materialize_tables, write_provenance
from dyar_ai_engine.evaluation.identity import IdentityMap
from dyar_ai_engine.evaluation.metrics import aggregate, score_project
from dyar_ai_engine.evaluation.protocol import (
    LISTED_F1_TOLERANCE,
    MAX_REGRESSION,
    MIN_GAIN,
    PROTOCOL_HASH,
    PROTOCOL_VERSION,
)
from dyar_ai_engine.evaluation.stats import (
    holm,
    paired_differences,
    promotion_decision,
    summarize_paired,
)
from dyar_ai_engine.evaluation.targets import fingerprint, load_targets
from dyar_ai_engine.mvp.retrieve import HistoricalIndex, HistoricalItem, load_index
from dyar_ai_engine.mvp.types import PredictedLine, PredictionResult
from dyar_ai_engine.train.coverage import catboost_justified
from dyar_ai_engine.train.errors import HoldoutTrainingError, TrainingError
from dyar_ai_engine.train.resources import inspect_resources
from dyar_ai_engine.train.types import SEED, FeatureRow

ETL_VERSION = "v3"
PRIMARY_RULE = "contracted"
OTHER_RULE = "contracted_or_billed"
ITEM_THRESHOLDS = (0.48, 0.50, 0.52)
ITEM_PROTECT = (0.0, 0.5, 0.8)
QTY_MODELS = ("median", "ridge", "rf")
RATE_MODELS = ("median", "ridge")
BASELINE = {
    "required_f1": 0.5724,
    "quantity_error": 0.5356,
    "cost_error": 0.6756,
}


@dataclass
class FoldTables:
    root: Path
    index: HistoricalIndex
    targets: dict
    train_ids: tuple[str, ...]


@dataclass
class FittedFold:
    evaluated: str
    train_ids: tuple[str, ...]
    item_choice: str
    qty_choice: str
    rate_choice: str
    threshold: float | None
    protect: float | None
    item_scaler: StandardScaler | None
    item_model: LogisticRegression | None
    qty_scaler: StandardScaler | None
    qty_model: object | None
    rate_scaler: StandardScaler | None
    rate_model: Ridge | None
    catalog: dict[str, tuple[str, str]]
    extra_rates: dict[str, list[Decimal]] = field(default_factory=dict)
    catboost_used: bool = False


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_sha256sums(directory: Path) -> dict[str, str]:
    sums = directory / "SHA256SUMS"
    if not sums.is_file():
        raise TrainingError(f"missing checksums: {sums}")
    verified: dict[str, str] = {}
    for line in sums.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        digest, name = line.split(None, 1)
        path = directory / name.strip()
        if not path.is_file():
            raise TrainingError(f"missing file: {path}")
        actual = sha256_file(path)
        if actual != digest:
            raise TrainingError(f"checksum mismatch: {path}")
        verified[name.strip()] = actual
    return verified


def development_ids(artifact_root: Path) -> list[str]:
    projects = pd.read_parquet(artifact_root / "etl" / ETL_VERSION / "projects.parquet")
    ids = sorted(projects["anon_id"].astype(str))
    if "split" in projects.columns:
        locked = projects[projects["split"].astype(str) == "holdout"]
        if len(locked):
            raise HoldoutTrainingError("holdout rows are present in the projects table")
    if len(ids) < 2:
        raise TrainingError("LOPO needs at least two development projects")
    return ids


def refuse_locked(artifact_root: Path, locked_id: str | None) -> None:
    if not locked_id:
        return
    root = artifact_root / "etl" / ETL_VERSION
    for path in root.glob("*.parquet"):
        frame = pd.read_parquet(path)
        locked_row = (
            "anon_id" in frame.columns and (frame["anon_id"].astype(str) == locked_id).any()
        )
        if locked_row and path.name != "projects.parquet":
            raise HoldoutTrainingError(f"{path.name} contains the locked project")


def keep_required_rows(fold_root: Path) -> None:
    targets = load_targets(fold_root, etl_version=ETL_VERSION, rule=PRIMARY_RULE)
    allowed = {
        (project_id, item.key)
        for project_id, project in targets.items()
        for item in project.items
        if item.status == "required"
    }
    path = fold_root / tables_dir(ETL_VERSION) / "contracted_quantities.parquet"
    frame = pd.read_parquet(path)
    keep = [
        (str(anon), str(key)) in allowed
        for anon, key in zip(frame["anon_id"], frame["catalog_key"], strict=True)
    ]
    frame.loc[keep].to_parquet(path, index=False)


def materialize_fold(
    source_root: Path,
    fold_root: Path,
    *,
    evaluated: str,
    extra_excluded: Sequence[str] = (),
) -> FoldTables:
    if fold_root.exists():
        shutil.rmtree(fold_root)
    excluded = {evaluated, *extra_excluded}
    materialize_tables(
        source_root / "etl" / ETL_VERSION,
        fold_root / tables_dir(ETL_VERSION),
        excluded=excluded,
    )
    keep_required_rows(fold_root)
    index = load_index(
        fold_root, exclude_anon_id=evaluated, holdout_anon_id=None, etl_version=ETL_VERSION
    )
    targets = load_targets(fold_root, etl_version=ETL_VERSION, rule=PRIMARY_RULE)
    train_ids = tuple(sorted(targets))
    if evaluated in train_ids:
        raise TrainingError("the evaluated project remained in a training fold")
    return FoldTables(fold_root, index, targets, train_ids)


def catalog_lookup(artifact_root: Path) -> dict[tuple[str, str], str]:
    catalog = pd.read_parquet(artifact_root / "etl" / ETL_VERSION / "boq_catalog.parquet")
    lookup: dict[tuple[str, str], list[str]] = {}
    for row in catalog.to_dict("records"):
        key = (
            normalize_description(str(row.get("description_normalized") or "")),
            normalize_unit(str(row.get("unit") or "")),
        )
        lookup.setdefault(key, []).append(str(row["catalog_key"]))
    unique = {}
    for key, values in lookup.items():
        distinct = sorted(set(values))
        if len(distinct) == 1:
            unique[key] = distinct[0]
    return unique


def load_eligible_rates(
    finance_dir: Path | None, catalog: Mapping[tuple[str, str], str]
) -> dict[str, dict[str, list[Decimal]]]:
    """Eligible billed rates only. Undated rows cannot prove a future-price check."""
    if finance_dir is None:
        return {}
    path = finance_dir / "billed_rates.jsonl"
    if not path.is_file():
        raise TrainingError(f"missing finance file: {path}")
    by_project: dict[str, dict[str, list[Decimal]]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if not row.get("training_eligible"):
            continue
        mapped = catalog.get(
            (
                normalize_description(str(row.get("description_normalized") or "")),
                normalize_unit(str(row.get("unit") or "")),
            )
        )
        rate = row.get("unit_rate")
        if mapped is None or rate in (None, ""):
            continue
        project = str(row["anon_id"])
        by_project.setdefault(project, {}).setdefault(mapped, []).append(Decimal(str(rate)))
    return by_project


def certificate_support(artifact_root: Path) -> dict[str, object]:
    certs = pd.read_parquet(artifact_root / "etl" / ETL_VERSION / "payment_certificates.parquet")
    supported = sorted(
        certs.loc[certs["total.presence"].astype(str) == "present", "anon_id"].astype(str).unique()
    )
    projects = sorted(certs["anon_id"].astype(str).unique())
    return {
        "supported_projects": supported,
        "unsupported_projects": [item for item in projects if item not in supported],
        "supported": len(supported),
        "unsupported": len(projects) - len(supported),
        "cost_model_trained": False,
        "reason": "certificate reconciliation is unsupported for most development projects",
    }


def _item_value(item: HistoricalItem) -> Decimal:
    if item.qty_median is None or item.rate_median is None:
        return Decimal("0")
    return item.qty_median * item.rate_median


def _item_features(index: HistoricalIndex, item: HistoricalItem) -> list[float]:
    n = max(index.n_projects, 1)
    family_n = sum(1 for families in index.project_families.values() if item.family in families)
    return [
        item.project_count / n,
        family_n / n,
        1.0 if item.unit == "pcs" else 0.0,
        1.0 if item.unit == "m2" else 0.0,
        float(item.project_count),
    ]


def fit_item_model(
    index: HistoricalIndex, targets: Mapping
) -> tuple[StandardScaler, LogisticRegression]:
    required = {
        project_id: {item.key for item in project.items if item.status == "required"}
        for project_id, project in targets.items()
    }
    family = {item.catalog_key: item.family for item in index.items}
    unit = {item.catalog_key: item.unit for item in index.items}
    keys = sorted({key for keys in required.values() for key in keys})
    features: list[list[float]] = []
    labels: list[int] = []
    projects = sorted(targets)
    for project_id in projects:
        others = [item for item in projects if item != project_id]
        n = max(len(others), 1)
        for key in keys:
            freq = sum(1 for other in others if key in required[other])
            family_n = sum(
                1
                for other in others
                if any(family.get(item) == family.get(key) for item in required[other])
            )
            features.append(
                [
                    freq / n,
                    family_n / n,
                    1.0 if unit.get(key) == "pcs" else 0.0,
                    1.0 if unit.get(key) == "m2" else 0.0,
                    float(freq),
                ]
            )
            labels.append(1 if key in required[project_id] else 0)
    labels_array = np.array(labels, dtype=np.int64)
    if len(set(labels)) < 2 or len(features) < 4:
        raise TrainingError("item model needs both required and absent training labels")
    scaler = StandardScaler()
    scaled = scaler.fit_transform(np.array(features, dtype=np.float64))
    model = LogisticRegression(max_iter=300, random_state=SEED, class_weight="balanced")
    model.fit(scaled, labels_array)
    return scaler, model


def select_items(
    index: HistoricalIndex,
    *,
    scaler: StandardScaler | None,
    model: LogisticRegression | None,
    threshold: float | None,
    protect: float | None,
) -> list[HistoricalItem]:
    baseline = [item for item in index.items if item.project_count >= 2]
    if not baseline:
        baseline = [item for item in index.items if item.project_count >= 1][:80]
    if scaler is None or model is None or threshold is None:
        return baseline
    scored = []
    for item in index.items:
        proba = float(model.predict_proba(scaler.transform([_item_features(index, item)]))[0, 1])
        scored.append((item, proba, _item_value(item)))
    frequent = [(item, proba, value) for item, proba, value in scored if item.project_count >= 2]
    ranked = sorted(frequent, key=lambda row: (-row[2], row[0].catalog_key))
    total = sum((value for _, _, value in ranked), Decimal("0"))
    protected: set[str] = set()
    running = Decimal("0")
    share = Decimal(str(protect or 0))
    if share > 0 and total > 0:
        for item, _proba, value in ranked:
            if running >= total * share:
                break
            protected.add(item.catalog_key)
            running += value
    chosen = [
        item
        for item, proba, _value in scored
        if item.catalog_key in protected or proba >= threshold
    ]
    return chosen or baseline


def _qty_training_rows(targets: Mapping, catalog: Mapping[str, tuple[str, str]]) -> list[tuple]:
    rows = []
    for project_id, project in targets.items():
        for item in project.items:
            if item.status != "required" or item.quantity is None or item.quantity <= 0:
                continue
            others = []
            for other_id, other in targets.items():
                if other_id == project_id:
                    continue
                for candidate in other.items:
                    if (
                        candidate.key == item.key
                        and candidate.status == "required"
                        and candidate.quantity is not None
                        and candidate.quantity > 0
                    ):
                        others.append(float(candidate.quantity))
            if not others:
                continue
            family, unit = catalog.get(item.key, ("other", item.unit))
            rows.append(
                (
                    math.log(float(item.quantity)),
                    math.log(median(others)),
                    float(len(others)),
                    1.0 if unit == "pcs" else 0.0,
                    1.0 if unit == "m2" else 0.0,
                    family,
                )
            )
    return rows


def fit_quantity_model(
    targets: Mapping, catalog: Mapping[str, tuple[str, str]], kind: str
) -> tuple[StandardScaler | None, object | None]:
    rows = _qty_training_rows(targets, catalog)
    if kind == "median" or len(rows) < 20:
        return None, None
    matrix = np.array([[row[1], row[2], row[3], row[4]] for row in rows], dtype=np.float64)
    labels = np.array([row[0] for row in rows], dtype=np.float64)
    if kind == "ridge":
        scaler = StandardScaler()
        model = Ridge(alpha=10.0, random_state=SEED)
        model.fit(scaler.fit_transform(matrix), labels)
        return scaler, model
    model = RandomForestRegressor(
        n_estimators=40,
        max_depth=3,
        min_samples_leaf=3,
        max_features="sqrt",
        random_state=SEED,
        n_jobs=1,
    )
    model.fit(matrix, labels)
    return None, model


def predict_quantity(
    item: HistoricalItem,
    *,
    kind: str,
    scaler: StandardScaler | None,
    model: object | None,
) -> Decimal | None:
    if item.qty_median is None:
        return None
    if kind == "median" or model is None or item.qty_median <= 0:
        return item.qty_median
    features = np.array(
        [
            [
                math.log(float(item.qty_median)),
                float(len(item.qty_by_project)),
                1.0 if item.unit == "pcs" else 0.0,
                1.0 if item.unit == "m2" else 0.0,
            ]
        ],
        dtype=np.float64,
    )
    if kind == "ridge" and scaler is not None:
        hat = float(model.predict(scaler.transform(features))[0])
    else:
        hat = float(model.predict(features)[0])
    value = Decimal(str(round(math.exp(hat), 4)))
    return value if value > 0 else item.qty_median


def _rate_values(item: HistoricalItem, extra: Mapping[str, list[Decimal]]) -> list[Decimal]:
    values = list(item.rate_by_project.values())
    values.extend(extra.get(item.catalog_key, ()))
    return [value for value in values if value > 0]


def fit_rate_model(
    index: HistoricalIndex, extra: Mapping[str, list[Decimal]]
) -> tuple[StandardScaler | None, Ridge | None]:
    features: list[list[float]] = []
    labels: list[float] = []
    for item in index.items:
        values = _rate_values(item, extra)
        if len(values) < 2:
            continue
        centre = float(median(values))
        if centre <= 0:
            continue
        for value in values:
            features.append(
                [
                    math.log(centre),
                    float(len(values)),
                    1.0 if item.unit == "pcs" else 0.0,
                    1.0 if item.unit == "m2" else 0.0,
                ]
            )
            labels.append(math.log(float(value)))
    if len(features) < 20:
        return None, None
    scaler = StandardScaler()
    model = Ridge(alpha=10.0, random_state=SEED)
    model.fit(scaler.fit_transform(np.array(features, dtype=np.float64)), np.array(labels))
    return scaler, model


def predict_rate(
    item: HistoricalItem,
    extra: Mapping[str, list[Decimal]],
    *,
    kind: str,
    scaler: StandardScaler | None,
    model: Ridge | None,
) -> Decimal | None:
    baseline = item.rate_median
    values = _rate_values(item, extra)
    if kind == "median" or model is None or scaler is None or baseline is None or baseline <= 0:
        return baseline
    features = np.array(
        [
            [
                math.log(float(baseline)),
                float(len(values) or 1),
                1.0 if item.unit == "pcs" else 0.0,
                1.0 if item.unit == "m2" else 0.0,
            ]
        ],
        dtype=np.float64,
    )
    hat = Decimal(str(round(math.exp(float(model.predict(scaler.transform(features))[0])), 4)))
    return hat if hat > 0 else baseline


def pack_result(lines: list[PredictedLine], project_id: str, pipeline: str) -> PredictionResult:
    categories: dict[str, Decimal | None] = {}
    incomplete: set[str] = set()
    for line in lines:
        if line.inclusion != "required":
            continue
        if not line.total_complete or line.line_total is None:
            incomplete.add(line.category)
            categories.setdefault(line.category, None)
            continue
        if line.category in incomplete:
            continue
        known = categories.get(line.category) or Decimal("0")
        categories[line.category] = known + line.line_total
    for name in incomplete:
        categories[name] = None
    complete = [line for line in lines if line.total_complete and line.line_total is not None]
    total = sum((line.line_total or Decimal("0") for line in complete), Decimal("0"))
    return PredictionResult(
        run_id=f"{pipeline}-{project_id[5:9]}",
        target_anon_id=project_id,
        lines=lines,
        category_totals=categories,
        project_total=total if complete and len(complete) == len(lines) else None,
        project_total_complete=bool(complete) and len(complete) == len(lines),
        pipeline=pipeline,
        training=True,
        models_trained=[pipeline],
    )


def predict_lines(fold: FoldTables, fitted: FittedFold, project_id: str) -> PredictionResult:
    chosen = select_items(
        fold.index,
        scaler=fitted.item_scaler,
        model=fitted.item_model,
        threshold=fitted.threshold,
        protect=fitted.protect,
    )
    lines = []
    for item in chosen:
        quantity = predict_quantity(
            item, kind=fitted.qty_choice, scaler=fitted.qty_scaler, model=fitted.qty_model
        )
        rate = predict_rate(
            item,
            fitted.extra_rates,
            kind=fitted.rate_choice,
            scaler=fitted.rate_scaler,
            model=fitted.rate_model,
        )
        total = None
        complete = False
        if quantity is not None and rate is not None:
            total = (quantity * rate).quantize(Decimal("0.01"))
            complete = True
        missing = []
        if quantity is None:
            missing.append("quantity")
        if rate is None:
            missing.append("unit_rate")
        lines.append(
            PredictedLine(
                item_code=item.catalog_key,
                description_ar=item.description,
                category=item.family,
                unit=item.unit,
                quantity=quantity,
                quantity_method=(
                    "trained_model" if fitted.qty_choice != "median" else "historical_retrieval"
                ),
                unit_rate=rate,
                unit_rate_source="historical_reference" if rate is not None else "unknown",
                line_total=total,
                evidence=[
                    f"items={fitted.item_choice}",
                    f"qty={fitted.qty_choice}",
                    f"rate={fitted.rate_choice}",
                ],
                review_status="ok" if complete else "unresolved",
                missing=missing,
                total_complete=complete,
                inclusion="required",
            )
        )
    return pack_result(lines, project_id, "dyar-supervised")


def _mean(rows: Sequence[Mapping], *path: str) -> float:
    values = []
    for row in rows:
        value: object = row
        for key in path:
            value = value[key]  # type: ignore[index]
        if value is not None:
            values.append(float(value))
    return sum(values) / len(values) if values else 0.0


def _score_choice(
    parent: FoldTables,
    left: str,
    evaluated: str,
    cache: dict,
    fitted_kwargs: dict,
    extra_rates: Mapping[str, list[Decimal]],
    catalog: Mapping[str, tuple[str, str]],
) -> dict:
    key = (str(parent.root), left, evaluated)
    if key not in cache:
        cache[key] = materialize_fold(
            parent.root, parent.root / "inner" / left, evaluated=left, extra_excluded=(evaluated,)
        )
    inner = cache[key]
    fitted = fit_from_choice(inner, extra_rates, catalog, **fitted_kwargs)
    prediction = predict_lines(inner, fitted, left)
    return score_project(prediction, parent.targets[left], IdentityMap())


def fit_from_choice(
    fold: FoldTables,
    extra_rates: Mapping[str, list[Decimal]],
    catalog: Mapping[str, tuple[str, str]],
    *,
    item_choice: str,
    qty_choice: str,
    rate_choice: str,
    threshold: float | None,
    protect: float | None,
) -> FittedFold:
    item_scaler = item_model = None
    if item_choice != "k2":
        try:
            item_scaler, item_model = fit_item_model(fold.index, fold.targets)
        except TrainingError:
            item_choice = "k2"
            threshold = None
            protect = None
    qty_scaler, qty_model = fit_quantity_model(fold.targets, catalog, qty_choice)
    rate_scaler, rate_model = (None, None)
    if rate_choice == "ridge":
        rate_scaler, rate_model = fit_rate_model(fold.index, extra_rates)
    return FittedFold(
        evaluated="",
        train_ids=fold.train_ids,
        item_choice=item_choice,
        qty_choice=qty_choice,
        rate_choice=rate_choice,
        threshold=threshold,
        protect=protect,
        item_scaler=item_scaler,
        item_model=item_model,
        qty_scaler=qty_scaler,
        qty_model=qty_model,
        rate_scaler=rate_scaler,
        rate_model=rate_model,
        catalog=dict(catalog),
        extra_rates={key: list(values) for key, values in extra_rates.items()},
        catboost_used=False,
    )


def _guards_ok(candidate: Sequence[Mapping], baseline: Sequence[Mapping]) -> bool:
    return (
        _mean(candidate, "listed", "f1") - _mean(baseline, "listed", "f1") >= -LISTED_F1_TOLERANCE
        and _mean(candidate, "quantity", "all_target_error")
        - _mean(baseline, "quantity", "all_target_error")
        <= MAX_REGRESSION
        and _mean(candidate, "quantity", "coverage") - _mean(baseline, "quantity", "coverage")
        >= -MAX_REGRESSION
        and _mean(candidate, "high_value", "missing_value_share")
        - _mean(baseline, "high_value", "missing_value_share")
        <= MAX_REGRESSION
    )


def choose_on_inner_folds(
    fold: FoldTables,
    evaluated: str,
    extra_rates: Mapping[str, list[Decimal]],
    catalog: Mapping[str, tuple[str, str]],
    cache: dict,
) -> dict[str, object]:
    baseline_rows = [
        _score_choice(
            fold,
            left,
            evaluated,
            cache,
            {
                "item_choice": "k2",
                "qty_choice": "median",
                "rate_choice": "median",
                "threshold": None,
                "protect": None,
            },
            extra_rates,
            catalog,
        )
        for left in fold.train_ids
    ]
    best_item = {
        "item_choice": "k2",
        "threshold": None,
        "protect": None,
        "f1": _mean(baseline_rows, "required", "f1"),
    }
    for protect in ITEM_PROTECT:
        for threshold in ITEM_THRESHOLDS:
            rows = [
                _score_choice(
                    fold,
                    left,
                    evaluated,
                    cache,
                    {
                        "item_choice": "logit",
                        "qty_choice": "median",
                        "rate_choice": "median",
                        "threshold": threshold,
                        "protect": protect,
                    },
                    extra_rates,
                    catalog,
                )
                for left in fold.train_ids
            ]
            f1 = _mean(rows, "required", "f1")
            baseline_f1 = _mean(baseline_rows, "required", "f1")
            gained = f1 - baseline_f1 >= MIN_GAIN
            if gained and _guards_ok(rows, baseline_rows) and f1 > float(best_item["f1"]):
                best_item = {
                    "item_choice": "logit",
                    "threshold": threshold,
                    "protect": protect,
                    "f1": f1,
                }
    item_kwargs = {
        "item_choice": best_item["item_choice"],
        "threshold": best_item["threshold"],
        "protect": best_item["protect"],
        "rate_choice": "median",
    }
    best_qty = "median"
    best_qty_error = _mean(
        [
            _score_choice(
                fold,
                left,
                evaluated,
                cache,
                {**item_kwargs, "qty_choice": "median"},
                extra_rates,
                catalog,
            )
            for left in fold.train_ids
        ],
        "quantity",
        "all_target_error",
    )
    median_qty_error = best_qty_error
    for kind in ("ridge", "rf"):
        rows = [
            _score_choice(
                fold,
                left,
                evaluated,
                cache,
                {**item_kwargs, "qty_choice": kind},
                extra_rates,
                catalog,
            )
            for left in fold.train_ids
        ]
        error = _mean(rows, "quantity", "all_target_error")
        improved = median_qty_error - error >= MIN_GAIN
        if improved and _guards_ok(rows, baseline_rows) and error < best_qty_error:
            best_qty = kind
            best_qty_error = error
    best_rate = "median"
    rate_rows = [
        _score_choice(
            fold,
            left,
            evaluated,
            cache,
            {**item_kwargs, "qty_choice": best_qty, "rate_choice": "median"},
            extra_rates,
            catalog,
        )
        for left in fold.train_ids
    ]
    best_cost = _mean(rate_rows, "comparable_cost", "wape_all_targets")
    ridge_rows = [
        _score_choice(
            fold,
            left,
            evaluated,
            cache,
            {**item_kwargs, "qty_choice": best_qty, "rate_choice": "ridge"},
            extra_rates,
            catalog,
        )
        for left in fold.train_ids
    ]
    ridge_cost = _mean(ridge_rows, "comparable_cost", "wape_all_targets")
    if best_cost - ridge_cost >= MIN_GAIN and _guards_ok(ridge_rows, baseline_rows):
        best_rate = "ridge"
    return {
        "item_choice": best_item["item_choice"],
        "threshold": best_item["threshold"],
        "protect": best_item["protect"],
        "qty_choice": best_qty,
        "rate_choice": best_rate,
    }


def catalog_meta(fold_root: Path) -> dict[str, tuple[str, str]]:
    catalog = pd.read_parquet(fold_root / tables_dir(ETL_VERSION) / "boq_catalog.parquet")
    return {
        str(row["catalog_key"]): (str(row.get("family") or "other"), str(row.get("unit") or ""))
        for row in catalog.to_dict("records")
    }


def extra_rates_for_fold(
    eligible: Mapping[str, Mapping[str, list[Decimal]]], train_ids: Sequence[str]
) -> dict[str, list[Decimal]]:
    merged: dict[str, list[Decimal]] = {}
    for project_id in train_ids:
        for key, values in eligible.get(project_id, {}).items():
            merged.setdefault(key, []).extend(values)
    return merged


def persist_fold(artifact: FittedFold, destination: Path) -> dict[str, str]:
    destination.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "evaluated": artifact.evaluated,
        "train_ids": list(artifact.train_ids),
        "item_choice": artifact.item_choice,
        "qty_choice": artifact.qty_choice,
        "rate_choice": artifact.rate_choice,
        "threshold": artifact.threshold,
        "protect": artifact.protect,
        "item_scaler": artifact.item_scaler,
        "item_model": artifact.item_model,
        "qty_scaler": artifact.qty_scaler,
        "qty_model": artifact.qty_model,
        "rate_scaler": artifact.rate_scaler,
        "rate_model": artifact.rate_model,
        "catalog": artifact.catalog,
        "extra_rates": {
            key: [str(value) for value in values] for key, values in artifact.extra_rates.items()
        },
        "catboost_used": False,
        "seed": SEED,
    }
    joblib.dump(payload, destination)
    write_provenance(destination, kind="fitted", fitted_on=artifact.train_ids)
    return {
        "path": str(destination),
        "sha256": sha256_file(destination),
        "provenance": str(destination) + ".provenance.json",
        "provenance_sha256": sha256_file(Path(str(destination) + ".provenance.json")),
    }


def load_fold_artifact(path: Path) -> FittedFold:
    payload = joblib.load(path)
    extra = {
        key: [Decimal(value) for value in values]
        for key, values in dict(payload.get("extra_rates") or {}).items()
    }
    return FittedFold(
        evaluated=str(payload["evaluated"]),
        train_ids=tuple(payload["train_ids"]),
        item_choice=str(payload["item_choice"]),
        qty_choice=str(payload["qty_choice"]),
        rate_choice=str(payload["rate_choice"]),
        threshold=payload["threshold"],
        protect=payload["protect"],
        item_scaler=payload["item_scaler"],
        item_model=payload["item_model"],
        qty_scaler=payload["qty_scaler"],
        qty_model=payload["qty_model"],
        rate_scaler=payload["rate_scaler"],
        rate_model=payload["rate_model"],
        catalog=dict(payload["catalog"]),
        extra_rates=extra,
        catboost_used=False,
    )


def baseline_prediction(fold: FoldTables, project_id: str) -> PredictionResult:
    fitted = FittedFold(
        evaluated=project_id,
        train_ids=fold.train_ids,
        item_choice="k2",
        qty_choice="median",
        rate_choice="median",
        threshold=None,
        protect=None,
        item_scaler=None,
        item_model=None,
        qty_scaler=None,
        qty_model=None,
        rate_scaler=None,
        rate_model=None,
        catalog={},
    )
    return predict_lines(fold, fitted, project_id)


def score_folds(
    predictions: Mapping[str, PredictionResult],
    targets: Mapping,
    other: Mapping,
) -> dict[str, object]:
    folds = {}
    other_folds = {}
    original = {}
    for project_id, prediction in predictions.items():
        folds[project_id] = score_project(prediction, targets[project_id], IdentityMap())
        other_folds[project_id] = score_project(prediction, other[project_id], IdentityMap())
        original[project_id] = score_project(prediction, targets[project_id], IdentityMap())
    return {
        "mapped": aggregate(folds),
        "other": aggregate(other_folds),
        "original": aggregate(original),
        "folds": folds,
        "other_folds": other_folds,
    }


def compare_to_baseline(
    candidate: Mapping[str, object], baseline: Mapping[str, object]
) -> dict[str, object]:
    item_base = {
        project: float(row["required"]["f1"])
        for project, row in baseline["folds"].items()  # type: ignore[index]
    }
    item_cand = {
        project: float(row["required"]["f1"])
        for project, row in candidate["folds"].items()  # type: ignore[index]
    }
    qty_base = {
        project: float(row["quantity"]["all_target_error"])
        for project, row in baseline["folds"].items()  # type: ignore[index]
    }
    qty_cand = {
        project: float(row["quantity"]["all_target_error"])
        for project, row in candidate["folds"].items()  # type: ignore[index]
    }
    item_summary = summarize_paired(paired_differences(item_cand, item_base), higher_is_better=True)
    qty_summary = summarize_paired(paired_differences(qty_cand, qty_base), higher_is_better=False)
    adjusted = holm(
        [float(item_summary["sign_flip_p_one_sided"]), float(qty_summary["sign_flip_p_one_sided"])]
    )
    mapped_c = candidate["mapped"]  # type: ignore[assignment]
    mapped_b = baseline["mapped"]  # type: ignore[assignment]
    listed_delta = float(mapped_c["listed"]["macro"]["f1"]) - float(
        mapped_b["listed"]["macro"]["f1"]
    )
    qty_delta = float(mapped_c["quantity"]["all_target_error"]) - float(
        mapped_b["quantity"]["all_target_error"]
    )
    cov_delta = float(mapped_c["quantity"]["coverage"]) - float(mapped_b["quantity"]["coverage"])
    hv_delta = float(mapped_c["high_value"]["missing_value_share"] or 0) - float(
        mapped_b["high_value"]["missing_value_share"] or 0
    )
    item_decision = promotion_decision(
        primary=item_summary,
        listed_f1_delta=listed_delta,
        worst_project_delta=float(mapped_c["required"]["worst_f1"]["value"])
        - float(mapped_b["required"]["worst_f1"]["value"]),
        quantity_error_delta=qty_delta,
        coverage_delta=cov_delta,
        high_value_delta=hv_delta,
        arithmetic_ok=bool(mapped_c["arithmetic_ok"]),
        higher_is_better=True,
        holm_p=adjusted[0],
    )
    qty_decision = promotion_decision(
        primary=qty_summary,
        listed_f1_delta=listed_delta,
        worst_project_delta=float(mapped_c["quantity"]["worst_all_target_error"]["value"])
        - float(mapped_b["quantity"]["worst_all_target_error"]["value"]),
        quantity_error_delta=qty_delta,
        coverage_delta=cov_delta,
        high_value_delta=hv_delta,
        arithmetic_ok=bool(mapped_c["arithmetic_ok"]),
        higher_is_better=False,
        holm_p=adjusted[1],
    )
    return {
        "item": {**item_summary, **item_decision},
        "quantity": {**qty_summary, **qty_decision},
        "listed_f1_delta": listed_delta,
        "quantity_error_delta": qty_delta,
        "coverage_delta": cov_delta,
        "high_value_delta": hv_delta,
        "cost_delta": float(mapped_c["comparable_cost"]["wape_all_targets"])
        - float(mapped_b["comparable_cost"]["wape_all_targets"]),
    }


def catboost_gate(n_projects: int) -> tuple[bool, str]:
    rows = [
        FeatureRow(
            project_id=f"p{index}",
            split="development",
            row_id=f"r{index}",
            family="paint",
            indoor_area_m2=Decimal("1"),
            outdoor_area_m2=Decimal("0"),
            room_count=1,
            indoor_room_count=1,
            outdoor_room_count=0,
            wall_length_m=Decimal("1"),
            wall_count=1,
            opening_count=0,
            door_count=0,
            window_count=0,
            ceiling_area_m2=Decimal("1"),
            design_tile=0,
            design_paint=1,
            design_gypsum=0,
            design_wood=0,
            scope_paint=1,
            scope_tile=0,
            scope_gypsum=0,
            scope_electrical=0,
            scope_plumbing=0,
            scope_carpentry=0,
            storeys=1,
            year_index=0,
            has_terrace=0,
            family_code=0,
        )
        for index in range(n_projects)
    ]
    return catboost_justified(rows)


def run_supervised(
    *,
    artifact_root: Path,
    output_dir: Path,
    finance_dir: Path | None = None,
    locked_id: str | None = None,
    work_dir: Path | None = None,
) -> dict[str, object]:
    refuse_locked(artifact_root, locked_id)
    projects = development_ids(artifact_root)
    catboost_ok, catboost_reason = catboost_gate(len(projects))
    if catboost_ok:
        raise TrainingError("CatBoost stayed gated for this run")
    catalog = catalog_lookup(artifact_root)
    eligible = load_eligible_rates(finance_dir, catalog)
    support = certificate_support(artifact_root)
    targets = load_targets(artifact_root, etl_version=ETL_VERSION, rule=PRIMARY_RULE)
    other = load_targets(artifact_root, etl_version=ETL_VERSION, rule=OTHER_RULE)
    work = work_dir or (output_dir / "work")
    work.mkdir(parents=True, exist_ok=True)
    cache: dict = {}
    predictions: dict[str, PredictionResult] = {}
    baseline_predictions: dict[str, PredictionResult] = {}
    choices = {}
    artifacts = {}
    for evaluated in projects:
        fold = materialize_fold(artifact_root, work / "folds" / evaluated, evaluated=evaluated)
        extra = extra_rates_for_fold(eligible, fold.train_ids)
        meta = catalog_meta(fold.root)
        choice = choose_on_inner_folds(fold, evaluated, extra, meta, cache)
        fitted = fit_from_choice(fold, extra, meta, **choice)  # type: ignore[arg-type]
        fitted.evaluated = evaluated
        fitted.train_ids = fold.train_ids
        dest = output_dir / "folds" / evaluated / "model.joblib"
        artifacts[evaluated] = persist_fold(fitted, dest)
        predictions[evaluated] = predict_lines(fold, fitted, evaluated)
        baseline_predictions[evaluated] = baseline_prediction(fold, evaluated)
        choices[evaluated] = choice
        (output_dir / "predictions").mkdir(parents=True, exist_ok=True)
        (output_dir / "predictions" / f"{evaluated}.json").write_text(
            predictions[evaluated].model_dump_json(indent=2) + "\n", encoding="utf-8"
        )
    scored = score_folds(predictions, targets, other)
    baseline = score_folds(baseline_predictions, targets, other)
    comparison = compare_to_baseline(scored, baseline)
    payload = {
        "protocol_version": PROTOCOL_VERSION,
        "protocol_hash": PROTOCOL_HASH,
        "etl_version": ETL_VERSION,
        "target_rule": PRIMARY_RULE,
        "other_rule": OTHER_RULE,
        "target_fingerprint": fingerprint(targets, etl_version=ETL_VERSION, rule=PRIMARY_RULE),
        "other_fingerprint": fingerprint(other, etl_version=ETL_VERSION, rule=OTHER_RULE),
        "projects": projects,
        "n_projects": len(projects),
        "holdout_used": False,
        "catboost_used": False,
        "catboost_skip_reason": catboost_reason,
        "device": "cpu",
        "resources": inspect_resources(),
        "official_harness_rerun": False,
        "choices": choices,
        "artifacts": artifacts,
        "certificate_support": support,
        "finance": {
            "eligible_rate_projects": sorted(eligible),
            "eligible_rate_rows": sum(
                len(values) for project in eligible.values() for values in project.values()
            ),
            "undated_prices": True,
            "cost_model_trained": False,
        },
        "baseline": {
            "mapped": baseline["mapped"],
            "other": baseline["other"],
            "folds": baseline["folds"],
        },
        "candidate": {
            "mapped": scored["mapped"],
            "other": scored["other"],
            "folds": scored["folds"],
        },
        "comparison": comparison,
        "default_unchanged": True,
        "promoted": bool(comparison["item"]["promoted"] or comparison["quantity"]["promoted"]),
        "experiment_h": {
            "available": True,
            "reason": "one fitted artifact per fold with training-project provenance",
        },
        "experiment_i": {
            "available": False,
            "reason": "combined hybrid needs promoted components scored together",
        },
        "measured_default": BASELINE,
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "result.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n", encoding="utf-8"
    )
    _write_sums(output_dir)
    return payload


def _write_sums(directory: Path) -> None:
    lines = []
    files = (item for item in directory.rglob("*") if item.is_file() and item.name != "SHA256SUMS")
    for path in sorted(files):
        if "work" in path.relative_to(directory).parts:
            continue
        lines.append(f"{sha256_file(path)}  {path.relative_to(directory).as_posix()}")
    (directory / "SHA256SUMS").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="dyar-supervised")
    parser.add_argument("--artifact-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--finance", type=Path, default=None)
    parser.add_argument("--locked-id", default="")
    args = parser.parse_args(argv)
    payload = run_supervised(
        artifact_root=args.artifact_root,
        output_dir=args.output,
        finance_dir=args.finance,
        locked_id=args.locked_id or None,
        work_dir=Path("/tmp/dyar-supervised-work-run"),
    )
    summary = {
        "required_f1": payload["candidate"]["mapped"]["required"]["macro"]["f1"],
        "quantity_error": payload["candidate"]["mapped"]["quantity"]["all_target_error"],
        "cost_error": payload["candidate"]["mapped"]["comparable_cost"]["wape_all_targets"],
        "promoted": payload["promoted"],
        "catboost_used": payload["catboost_used"],
        "holdout_used": payload["holdout_used"],
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
