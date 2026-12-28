"""Small-data quantity models. Fit only on training-fold projects."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.mvp.retrieve import HistoricalItem


MIN_RIDGE_PROJECTS = 4
MIN_KNN_PROJECTS = 2
MIN_CATBOOST_PROJECTS = 20


def eligibility(item: HistoricalItem, n_projects: int) -> dict[str, object]:
    n = len(item.qty_by_project)
    return {
        "catalog_key": item.catalog_key,
        "independent_projects_with_qty": n,
        "ridge": n >= MIN_RIDGE_PROJECTS,
        "knn": n >= MIN_KNN_PROJECTS,
        "random_forest": n >= MIN_RIDGE_PROJECTS,
        "catboost": n_projects >= MIN_CATBOOST_PROJECTS,
        "reason": (
            "catboost_ineligible_n_projects"
            if n_projects < MIN_CATBOOST_PROJECTS
            else "eligible_subset"
        ),
    }


def knn_quantity(item: HistoricalItem, neighbor_ids: list[str], *, k: int = 3) -> Decimal | None:
    values: list[Decimal] = []
    for anon in neighbor_ids:
        if anon in item.qty_by_project:
            values.append(item.qty_by_project[anon])
        if len(values) >= k:
            break
    if len(values) < MIN_KNN_PROJECTS:
        return None
    values.sort()
    mid = values[len(values) // 2]
    return mid


def ridge_quantity(item: HistoricalItem) -> tuple[Decimal | None, str]:
    """Ridge on a constant intercept is the training-fold mean; skip without covariates."""
    n = len(item.qty_by_project)
    if n < MIN_RIDGE_PROJECTS:
        return None, "ridge_ineligible"
    try:
        import numpy as np
        from sklearn.linear_model import Ridge
    except ImportError:
        return None, "sklearn_missing"
    y = np.array([float(v) for v in item.qty_by_project.values()], dtype=float)
    x = np.ones((len(y), 1), dtype=float)
    model = Ridge(alpha=1.0)
    model.fit(x, y)
    pred = Decimal(str(model.predict([[1.0]])[0]))
    return pred.quantize(Decimal("0.01")), "ridge_intercept_mean"
