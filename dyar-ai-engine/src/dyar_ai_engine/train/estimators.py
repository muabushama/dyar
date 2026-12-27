"""Baselines and regularized estimators. CatBoost is gated on coverage."""

from __future__ import annotations

from decimal import Decimal
from statistics import median

import numpy as np
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.linear_model import LogisticRegression, Ridge

from dyar_ai_engine.train.coverage import catboost_justified
from dyar_ai_engine.train.features import feature_matrix, fit_scaler, transform_scaler
from dyar_ai_engine.train.isolation import assert_no_holdout
from dyar_ai_engine.train.policy import (
    engineering_present,
    engineering_project_value,
    engineering_quantity,
)
from dyar_ai_engine.train.split import project_ids
from dyar_ai_engine.train.types import SEED, FeatureRow, TaskId

ClassifierName = str


def catboost_status(rows: list[FeatureRow]) -> tuple[bool, str]:
    return catboost_justified(rows)


def predict_fold(
    name: str,
    task: TaskId,
    train: list[FeatureRow],
    test: list[FeatureRow],
    *,
    holdout_id: str,
) -> list[tuple[Decimal, bool]]:
    assert_no_holdout(train, holdout_id=holdout_id, where=f"predict:{name}")
    if name == "historical_median":
        return _median_predict(task, train, test)
    if name == "qty_per_area":
        return _qty_per_area(task, train, test)
    if name == "engineering_only":
        return _engineering(task, test)
    if name == "similar_project_nn":
        return _nearest_project(task, train, test, holdout_id=holdout_id)
    if name == "ridge":
        return _ridge(task, train, test, holdout_id=holdout_id)
    if name == "regularized_rf":
        return _forest(task, train, test, holdout_id=holdout_id)
    if name == "catboost":
        ok, reason = catboost_justified(train)
        if not ok:
            return [(Decimal("0"), True) for _ in test]
        return _catboost(task, train, test, holdout_id=holdout_id, reason=reason)
    raise ValueError(f"unknown estimator {name}")


def _label(task: TaskId, row: FeatureRow) -> Decimal | None:
    if task == "A":
        return None if row.present is None else Decimal(row.present)
    if task == "B":
        return row.quantity
    if task == "C":
        return row.deviation
    return row.project_value


def _clip(task: TaskId, value: Decimal) -> Decimal:
    if task in {"B", "D"} and value < 0:
        return Decimal("0")
    return value


def _median_predict(
    task: TaskId, train: list[FeatureRow], test: list[FeatureRow]
) -> list[tuple[Decimal, bool]]:
    values = [v for row in train if (v := _label(task, row)) is not None]
    if not values:
        return [(Decimal("0"), True) for _ in test]
    if task == "D":
        by_project = {}
        for row in train:
            if row.project_value is not None:
                by_project[row.project_id] = row.project_value
        values = list(by_project.values())
    centre = Decimal(str(median(values)))
    if task == "A":
        centre = Decimal("1") if centre >= Decimal("0.5") else Decimal("0")
    return [(_clip(task, centre), False) for _ in test]


def _qty_per_area(
    task: TaskId, train: list[FeatureRow], test: list[FeatureRow]
) -> list[tuple[Decimal, bool]]:
    if task == "A":
        return [(Decimal("0"), True) for _ in test]
    rates: list[Decimal] = []
    for row in train:
        label = _label(task, row)
        if label is None or row.indoor_area_m2 == 0:
            continue
        if task == "D":
            continue
        rates.append(label / row.indoor_area_m2)
    if task == "D":
        seen: dict[str, FeatureRow] = {}
        for row in train:
            seen[row.project_id] = row
        for row in seen.values():
            if row.project_value is not None and row.indoor_area_m2 != 0:
                rates.append(row.project_value / row.indoor_area_m2)
    if not rates:
        return [(Decimal("0"), True) for _ in test]
    rate = Decimal(str(median(rates)))
    return [
        (_clip(task, (rate * row.indoor_area_m2).quantize(Decimal("0.0001"))), False)
        for row in test
    ]


def _engineering(task: TaskId, test: list[FeatureRow]) -> list[tuple[Decimal, bool]]:
    out: list[tuple[Decimal, bool]] = []
    for row in test:
        if task == "A":
            out.append((Decimal(engineering_present(row)), False))
        elif task == "B":
            out.append((_clip(task, engineering_quantity(row)), False))
        elif task == "C":
            out.append((Decimal("0"), False))
        else:
            out.append((_clip(task, engineering_project_value(row)), False))
    return out


def _nearest_project(
    task: TaskId,
    train: list[FeatureRow],
    test: list[FeatureRow],
    *,
    holdout_id: str,
) -> list[tuple[Decimal, bool]]:
    scaler, _ = fit_scaler(train, holdout_id=holdout_id)
    train_ids = project_ids(train)
    means = []
    neighbor_rows: dict[str, list[FeatureRow]] = {}
    for pid in train_ids:
        group = [row for row in train if row.project_id == pid]
        means.append(transform_scaler(scaler, group).mean(axis=0))
        neighbor_rows[pid] = group
    mean_mat = np.vstack(means)
    cache: dict[str, str] = {}
    result: list[tuple[Decimal, bool]] = []
    for row in test:
        if row.project_id not in cache:
            group = [item for item in test if item.project_id == row.project_id]
            vec = transform_scaler(scaler, group).mean(axis=0)
            dist = np.linalg.norm(mean_mat - vec, axis=1)
            cache[row.project_id] = train_ids[int(dist.argmin())]
        neighbor = cache[row.project_id]
        matched = next(
            (item for item in neighbor_rows[neighbor] if item.family == row.family),
            None,
        )
        if matched is None:
            result.append((Decimal("0"), True))
            continue
        label = _label(task, matched)
        if label is None:
            result.append((Decimal("0"), True))
            continue
        if task == "A":
            result.append((Decimal("1") if label >= Decimal("0.5") else Decimal("0"), False))
            continue
        if task in {"B", "C", "D"}:
            area_n = matched.indoor_area_m2
            scale = row.indoor_area_m2 / area_n if area_n else Decimal("1")
            result.append((_clip(task, (label * scale).quantize(Decimal("0.0001"))), False))
            continue
        result.append((_clip(task, label), False))
    return result


def _ridge(
    task: TaskId,
    train: list[FeatureRow],
    test: list[FeatureRow],
    *,
    holdout_id: str,
) -> list[tuple[Decimal, bool]]:
    alpha = _nested_ridge_alpha(task, train, holdout_id=holdout_id)
    return _ridge_fit_predict(task, train, test, alpha=alpha, holdout_id=holdout_id)


def _nested_ridge_alpha(task: TaskId, train: list[FeatureRow], *, holdout_id: str) -> float:
    projects = project_ids(train)
    if len(projects) < 3:
        return 10.0
    best_alpha = 10.0
    best_err: Decimal | None = None
    for alpha in (1.0, 10.0, 100.0):
        errs: list[Decimal] = []
        for left in projects:
            inner_train = [row for row in train if row.project_id != left]
            inner_test = [row for row in train if row.project_id == left]
            if len(inner_train) < 2 or not inner_test:
                continue
            preds = _ridge_fit_predict(
                task, inner_train, inner_test, alpha=alpha, holdout_id=holdout_id
            )
            for row, (hat, unresolved) in zip(inner_test, preds, strict=True):
                if unresolved:
                    continue
                label = _label(task, row)
                if label is None:
                    continue
                errs.append(abs(label - hat))
        if not errs:
            continue
        mean_err = sum(errs) / Decimal(len(errs))
        if best_err is None or mean_err < best_err:
            best_err = mean_err
            best_alpha = alpha
    return best_alpha


def _ridge_fit_predict(
    task: TaskId,
    train: list[FeatureRow],
    test: list[FeatureRow],
    *,
    alpha: float,
    holdout_id: str,
) -> list[tuple[Decimal, bool]]:
    scaler, x_train = fit_scaler(train, holdout_id=holdout_id)
    x_test = transform_scaler(scaler, test)
    y = np.array([float(_label(task, row) or 0) for row in train], dtype=np.float64)
    if task == "A":
        model = LogisticRegression(alpha=alpha, max_iter=200, random_state=SEED)
        model.fit(x_train, y.astype(int))
        pred = model.predict(x_test)
        return [(Decimal(int(value)), False) for value in pred]
    model = Ridge(alpha=alpha, random_state=SEED)
    model.fit(x_train, y)
    pred = model.predict(x_test)
    return [
        (_clip(task, Decimal(str(round(float(value), 4)))), False) for value in pred
    ]


def _forest(
    task: TaskId,
    train: list[FeatureRow],
    test: list[FeatureRow],
    *,
    holdout_id: str,
) -> list[tuple[Decimal, bool]]:
    scaler, x_train = fit_scaler(train, holdout_id=holdout_id)
    x_test = transform_scaler(scaler, test)
    y = np.array([float(_label(task, row) or 0) for row in train], dtype=np.float64)
    params = {
        "n_estimators": 40,
        "max_depth": 3,
        "min_samples_leaf": 3,
        "max_features": "sqrt",
        "random_state": SEED,
        "n_jobs": 1,
    }
    if task == "A":
        model = RandomForestClassifier(**params)
        model.fit(x_train, y.astype(int))
        pred = model.predict(x_test)
        return [(Decimal(int(value)), False) for value in pred]
    model = RandomForestRegressor(**params)
    model.fit(x_train, y)
    pred = model.predict(x_test)
    return [
        (_clip(task, Decimal(str(round(float(value), 4)))), False) for value in pred
    ]


def _catboost(
    task: TaskId,
    train: list[FeatureRow],
    test: list[FeatureRow],
    *,
    holdout_id: str,
    reason: str,
) -> list[tuple[Decimal, bool]]:
    del reason
    from catboost import CatBoostClassifier, CatBoostRegressor

    x_train = feature_matrix(train)
    x_test = feature_matrix(test)
    y = np.array([float(_label(task, row) or 0) for row in train], dtype=np.float64)
    assert_no_holdout(train, holdout_id=holdout_id, where="catboost")
    params = {
        "depth": 3,
        "iterations": 40,
        "learning_rate": 0.1,
        "random_seed": SEED,
        "verbose": False,
        "allow_writing_files": False,
        "thread_count": 1,
    }
    if task == "A":
        model = CatBoostClassifier(**params)
        model.fit(x_train, y.astype(int))
        pred = model.predict(x_test)
        return [(Decimal(int(value)), False) for value in pred]
    model = CatBoostRegressor(**params)
    model.fit(x_train, y)
    pred = model.predict(x_test)
    return [
        (_clip(task, Decimal(str(round(float(value), 4)))), False) for value in pred
    ]
