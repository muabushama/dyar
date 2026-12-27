"""Holdout project rows never enter fit, transforms, or nested validation."""

from __future__ import annotations

from collections.abc import Iterable

from dyar_ai_engine.train.errors import HoldoutTrainingError
from dyar_ai_engine.train.types import FeatureRow


def development_rows(rows: Iterable[FeatureRow], *, holdout_id: str) -> list[FeatureRow]:
    selected: list[FeatureRow] = []
    for row in rows:
        if row.split == "holdout" or row.project_id == holdout_id:
            continue
        selected.append(row)
    return selected


def assert_no_holdout(rows: Iterable[FeatureRow], *, holdout_id: str, where: str) -> None:
    leaked = [
        row.project_id
        for row in rows
        if row.split == "holdout" or row.project_id == holdout_id
    ]
    if leaked:
        raise HoldoutTrainingError(f"{where}: holdout rows cannot be used ({sorted(set(leaked))})")
