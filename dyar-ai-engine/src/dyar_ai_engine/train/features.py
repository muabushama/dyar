"""Sklearn float matrix at the estimator boundary only. Not money of record."""

from __future__ import annotations

import numpy as np
from sklearn.preprocessing import StandardScaler

from dyar_ai_engine.train.isolation import assert_no_holdout
from dyar_ai_engine.train.leakage import assert_allowed_features
from dyar_ai_engine.train.types import ALLOWED_FEATURES, FeatureRow


def feature_matrix(rows: list[FeatureRow]) -> np.ndarray:
    assert_allowed_features(ALLOWED_FEATURES)
    matrix = np.array(
        [[float(row.features()[name]) for name in ALLOWED_FEATURES] for row in rows],
        dtype=np.float64,
    )
    return matrix


def fit_scaler(
    train: list[FeatureRow], *, holdout_id: str
) -> tuple[StandardScaler, np.ndarray]:
    assert_no_holdout(train, holdout_id=holdout_id, where="fit_scaler")
    scaler = StandardScaler()
    fitted = scaler.fit_transform(feature_matrix(train))
    return scaler, fitted


def transform_scaler(scaler: StandardScaler, rows: list[FeatureRow]) -> np.ndarray:
    return scaler.transform(feature_matrix(rows))
