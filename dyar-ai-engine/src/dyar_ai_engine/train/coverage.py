"""Skip CatBoost and item-specific models when project coverage is too thin."""

from __future__ import annotations

from dyar_ai_engine.train.types import (
    MIN_CATBOOST_PROJECTS,
    MIN_CATBOOST_ROWS,
    MIN_ITEM_PROJECTS,
    FeatureRow,
)


def catboost_justified(rows: list[FeatureRow]) -> tuple[bool, str]:
    n_projects = len({row.project_id for row in rows})
    n_rows = len(rows)
    if n_projects < MIN_CATBOOST_PROJECTS:
        return False, (
            f"CatBoost skipped: {n_projects} development projects "
            f"< {MIN_CATBOOST_PROJECTS} required"
        )
    if n_rows < MIN_CATBOOST_ROWS:
        return False, f"CatBoost skipped: {n_rows} rows < {MIN_CATBOOST_ROWS} required"
    return True, ""


def families_with_coverage(rows: list[FeatureRow]) -> set[str]:
    counts: dict[str, set[str]] = {}
    for row in rows:
        if row.present:
            counts.setdefault(row.family, set()).add(row.project_id)
    return {family for family, projects in counts.items() if len(projects) >= MIN_ITEM_PROJECTS}


def item_specific_allowed(train: list[FeatureRow], family: str) -> bool:
    projects = {row.project_id for row in train if row.family == family and row.present}
    return len(projects) >= MIN_ITEM_PROJECTS
