from decimal import Decimal

import pytest

from dyar_ai_engine.train.corpus import HOLDOUT_ID, synthetic_corpus
from dyar_ai_engine.train.engine import run_synthetic_training
from dyar_ai_engine.train.errors import HoldoutTrainingError, LeakageError
from dyar_ai_engine.train.estimators import predict_fold
from dyar_ai_engine.train.features import feature_matrix
from dyar_ai_engine.train.isolation import assert_no_holdout, development_rows
from dyar_ai_engine.train.leakage import assert_allowed_features
from dyar_ai_engine.train.split import assert_group_split, lopo_folds
from dyar_ai_engine.train.types import ALLOWED_FEATURES, FORBIDDEN_FEATURES, FeatureRow


def test_synthetic_lopo_and_selection(tmp_path) -> None:
    run = run_synthetic_training(tmp_path)
    assert run.synthetic is True
    assert run.independent_real_projects is False
    assert run.holdout_used is False
    assert run.n_development_projects == 9
    assert run.catboost_used is False
    assert "CatBoost skipped" in run.catboost_skip_reason
    by_task = {item.task: item for item in run.outcomes}
    assert by_task["A"].selected == "engineering_only"
    assert by_task["A"].scores[0].name == "historical_median"
    assert any(item.f1 is not None and item.f1 > Decimal("0.5") for item in by_task["A"].scores)
    assert by_task["B"].n_rows > 0
    assert by_task["C"].n_projects == 5
    assert by_task["D"].n_projects == 9
    assert run.persist.persisted is True
    assert run.persist.artifact_hash
    assert (tmp_path / "train" / "v1").is_dir()


def test_missing_artifact_dest_is_a_blocker() -> None:
    run = run_synthetic_training(None)
    assert run.persist.persisted is False
    assert "DYAR_ARTIFACT_ROOT missing" in run.persist.reason


def test_holdout_never_enters_fit() -> None:
    rows, holdout_id = synthetic_corpus()
    assert holdout_id == HOLDOUT_ID
    development = development_rows(rows, holdout_id=holdout_id)
    assert all(row.project_id != holdout_id for row in development)
    with pytest.raises(HoldoutTrainingError):
        assert_no_holdout(rows, holdout_id=holdout_id, where="test")
    for train, test, left in lopo_folds(development, holdout_id=holdout_id):
        assert_group_split(train, test)
        assert left not in {row.project_id for row in train}
        assert {row.project_id for row in test} == {left}


def test_forbidden_features_rejected() -> None:
    with pytest.raises(LeakageError):
        assert_allowed_features(["indoor_area_m2", "executed_qty"])
    with pytest.raises(LeakageError):
        assert_allowed_features(["final_cost"])
    assert_allowed_features(ALLOWED_FEATURES)
    assert "executed_qty" in FORBIDDEN_FEATURES


def test_nonnegative_physical_quantity() -> None:
    rows, holdout_id = synthetic_corpus()
    development = development_rows(rows, holdout_id=holdout_id)
    train = [row for row in development if row.project_id != "SYNTH-ML-01"]
    test = [
        row
        for row in development
        if row.project_id == "SYNTH-ML-01" and row.family == "electrical"
    ]
    preds = predict_fold("ridge", "B", train, test, holdout_id=holdout_id)
    assert all(hat >= 0 for hat, _unresolved in preds)


def test_feature_matrix_uses_allowlist_only() -> None:
    rows, holdout_id = synthetic_corpus()
    development = development_rows(rows, holdout_id=holdout_id)
    matrix = feature_matrix(development[:3])
    assert matrix.shape[1] == len(ALLOWED_FEATURES)


def test_row_is_not_an_independent_real_project() -> None:
    rows, _holdout = synthetic_corpus()
    assert all(row.marker == "SYNTHETIC" for row in rows)
    assert isinstance(rows[0], FeatureRow)
