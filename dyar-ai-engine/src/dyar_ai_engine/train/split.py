"""Leave-one-project-out. Never a random row split."""

from __future__ import annotations

from collections.abc import Iterator

from dyar_ai_engine.train.errors import TrainingError
from dyar_ai_engine.train.isolation import assert_no_holdout
from dyar_ai_engine.train.types import FeatureRow


def project_ids(rows: list[FeatureRow]) -> list[str]:
    return sorted({row.project_id for row in rows})


def lopo_folds(
    rows: list[FeatureRow], *, holdout_id: str
) -> Iterator[tuple[list[FeatureRow], list[FeatureRow], str]]:
    assert_no_holdout(rows, holdout_id=holdout_id, where="lopo_folds")
    ids = project_ids(rows)
    if len(ids) < 2:
        raise TrainingError("LOPO needs at least two development projects")
    for left_out in ids:
        train = [row for row in rows if row.project_id != left_out]
        test = [row for row in rows if row.project_id == left_out]
        train_ids = {row.project_id for row in train}
        test_ids = {row.project_id for row in test}
        if train_ids & test_ids:
            raise TrainingError("project leaked across LOPO fold")
        if left_out in train_ids:
            raise TrainingError("left-out project present in train")
        yield train, test, left_out


def assert_group_split(train: list[FeatureRow], test: list[FeatureRow]) -> None:
    overlap = {row.project_id for row in train} & {row.project_id for row in test}
    if overlap:
        raise TrainingError(f"random-like leakage: projects on both sides {sorted(overlap)}")
