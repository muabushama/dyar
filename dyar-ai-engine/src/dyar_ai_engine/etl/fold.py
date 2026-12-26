"""Learned preprocessing that must be fit only on training-fold projects."""

from __future__ import annotations

import re
from collections import Counter

from dyar_ai_engine.etl.taxonomy import normalize_description

_TOKEN = re.compile(r"[A-Za-z\u0600-\u06FF0-9]+")


class FoldTokenVocabulary:
    """Document-frequency vocabulary. Fitting on holdout ids is forbidden."""

    def __init__(self, *, min_df: int = 2) -> None:
        self.min_df = min_df
        self.vocabulary: frozenset[str] = frozenset()
        self.fitted_project_ids: frozenset[str] = frozenset()

    def fit(
        self,
        texts_by_project: dict[str, list[str]],
        *,
        holdout_id: str | None,
    ) -> None:
        if holdout_id and holdout_id in texts_by_project:
            raise ValueError("learned preprocessing must not fit on holdout projects")
        df: Counter[str] = Counter()
        for texts in texts_by_project.values():
            seen: set[str] = set()
            for text in texts:
                seen.update(tokenize(text))
            df.update(seen)
        self.vocabulary = frozenset(token for token, count in df.items() if count >= self.min_df)
        self.fitted_project_ids = frozenset(texts_by_project)

    def transform(self, text: str) -> tuple[str, ...]:
        return tuple(token for token in tokenize(text) if token in self.vocabulary)


def tokenize(text: str) -> list[str]:
    return _TOKEN.findall(normalize_description(text))
