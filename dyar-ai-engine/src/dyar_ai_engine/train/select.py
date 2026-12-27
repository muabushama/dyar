"""Pick the simplest estimator that beats historical median by a margin."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.train.types import (
    COMPLEXITY,
    F1_MARGIN,
    WAPE_MARGIN,
    EstimatorScore,
    TaskId,
)


def simplest_useful(task: TaskId, scores: list[EstimatorScore], *, catboost_used: bool) -> str:
    by_name = {item.name: item for item in scores if item.n_scored > 0}
    baseline = by_name.get("historical_median")
    for name in COMPLEXITY:
        if name == "historical_median":
            continue
        if name == "qty_per_area" and task == "A":
            continue
        if name == "catboost" and not catboost_used:
            continue
        score = by_name.get(name)
        if score is None:
            continue
        if _beats(task, baseline, score):
            return name
    return "historical_median"


def _beats(task: TaskId, baseline: EstimatorScore | None, score: EstimatorScore) -> bool:
    if baseline is None:
        return True
    if task == "A":
        if score.f1 is None or baseline.f1 is None:
            return False
        return score.f1 >= baseline.f1 + F1_MARGIN
    left = _wape(score)
    right = _wape(baseline)
    if left is None or right is None:
        return False
    return left <= right - WAPE_MARGIN


def _wape(score: EstimatorScore) -> Decimal | None:
    if score.wape is not None:
        return score.wape
    if score.project_cost_wape is not None:
        return score.project_cost_wape
    return None
