"""Experiment H plugin. Fits on the fold's training projects only."""

from __future__ import annotations

import os
from pathlib import Path

from dyar_ai_engine.evaluation.fold import FoldData
from dyar_ai_engine.evaluation.strategies import Experiment
from dyar_ai_engine.mvp.types import PredictionResult
from dyar_ai_engine.train.supervised import (
    FittedFold,
    FoldTables,
    catalog_meta,
    extra_rates_for_fold,
    fit_from_choice,
    load_fold_artifact,
    predict_lines,
)


class SupervisedStrategy:
    def __init__(self) -> None:
        self.fitted: FittedFold | None = None
        self.fold_tables: FoldTables | None = None

    def fit(self, fold: FoldData) -> None:
        artifact_dir = os.environ.get("DYAR_SUPERVISED_DIR", "").strip()
        if artifact_dir:
            path = Path(artifact_dir) / "folds" / fold.project_id / "model.joblib"
            if path.is_file():
                loaded = load_fold_artifact(path)
                if fold.project_id in loaded.train_ids:
                    raise RuntimeError("fitted artifact includes the evaluated project")
                self.fitted = loaded
        catalog = catalog_meta(fold.artifact_root)
        self.fold_tables = FoldTables(
            root=fold.artifact_root,
            index=fold.history(),
            targets=fold.train_targets(),
            train_ids=fold.train_ids,
        )
        if self.fitted is None:
            extra = extra_rates_for_fold({}, fold.train_ids)
            self.fitted = fit_from_choice(
                self.fold_tables,
                extra,
                catalog,
                item_choice="k2",
                qty_choice="median",
                rate_choice="median",
                threshold=None,
                protect=None,
            )
            self.fitted.evaluated = fold.project_id
            self.fitted.train_ids = fold.train_ids

    def predict(self, fold: FoldData) -> PredictionResult:
        if self.fitted is None or self.fold_tables is None:
            raise RuntimeError("supervised strategy was not fitted")
        if fold.project_id in self.fitted.train_ids:
            raise RuntimeError("the evaluated project was used in training")
        return predict_lines(self.fold_tables, self.fitted, fold.project_id)


def factory() -> SupervisedStrategy:
    return SupervisedStrategy()


experiment = Experiment("H", "trained ML components", factory)
