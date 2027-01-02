"""What a strategy may see for one evaluated project. There is no other way to reach the data."""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import pandas as pd

from dyar_ai_engine.etl.versions import resolve_etl_version
from dyar_ai_engine.evaluation.errors import ProtocolError
from dyar_ai_engine.evaluation.guards import check_split, materialize_tables
from dyar_ai_engine.evaluation.identity import IdentityMap
from dyar_ai_engine.evaluation.metrics import score_project
from dyar_ai_engine.evaluation.targets import PRIMARY_RULE, ProjectTargets, Rule, load_targets
from dyar_ai_engine.mvp.retrieve import HistoricalIndex, load_index
from dyar_ai_engine.mvp.types import PredictionResult


def tables_dir(version: str) -> Path:
    return Path("etl") / resolve_etl_version(version)


@dataclass(frozen=True)
class ProjectDocuments:
    """Pre-construction inputs of one project. Workbooks and contracts are never listed here."""

    drawing: Path | None = None
    design: Path | None = None
    info: Path | None = None
    pdfs: tuple[Path, ...] = ()

    def paths(self) -> list[Path]:
        named = [path for path in (self.drawing, self.design, self.info) if path is not None]
        return sorted({*named, *self.pdfs})


@dataclass(frozen=True)
class FoldData:
    """One fold. `artifact_root` holds only the training projects' tables and admitted artifacts."""

    project_id: str
    train_ids: tuple[str, ...]
    artifact_root: Path
    documents: ProjectDocuments
    train_documents: Mapping[str, ProjectDocuments]
    # Identity-map entries for items that occur in training projects. Empty for original keys.
    identity_entries: Mapping[str, str] = field(default_factory=dict)
    etl_version: str = "v2"
    target_rule: Rule = PRIMARY_RULE
    _answer: ProjectTargets | None = None

    def history(self) -> HistoricalIndex:
        return load_index(
            self.artifact_root,
            exclude_anon_id=self.project_id,
            holdout_anon_id=None,
            etl_version=self.etl_version,
        )

    def table(self, name: str) -> pd.DataFrame:
        path = self.artifact_root / tables_dir(self.etl_version) / f"{name}.parquet"
        return pd.read_parquet(path)

    def train_targets(self) -> dict[str, ProjectTargets]:
        """Labels of the training projects only."""
        return load_targets(self.artifact_root, etl_version=self.etl_version, rule=self.target_rule)

    def inner_folds(self) -> Iterator[FoldData]:
        """Leave-one-project-out inside the training projects. Choose models and thresholds here."""
        answers = self.train_targets()
        for left_out in self.train_ids:
            rest = tuple(item for item in self.train_ids if item != left_out)
            check_split(rest, left_out, locked_id=None)
            root = self.artifact_root / "inner" / left_out
            tables = tables_dir(self.etl_version)
            materialize_tables(
                self.artifact_root / tables, root / tables, excluded={left_out, self.project_id}
            )
            for item in self.artifact_root.iterdir():
                if item.name not in {"etl", "inner", "mvp"} and not (root / item.name).exists():
                    (root / item.name).symlink_to(item)
            yield FoldData(
                project_id=left_out,
                train_ids=rest,
                artifact_root=root,
                documents=self.train_documents.get(left_out, ProjectDocuments()),
                train_documents={
                    key: value for key, value in self.train_documents.items() if key != left_out
                },
                identity_entries=self.identity_entries,
                etl_version=self.etl_version,
                target_rule=self.target_rule,
                _answer=answers[left_out],
            )

    def score(self, result: PredictionResult) -> dict[str, object]:
        """Inner folds only. An outer fold has no answer here, so a strategy cannot score itself."""
        if self._answer is None:
            raise ProtocolError("the evaluated project cannot be scored from inside a strategy")
        identity = (
            IdentityMap("fold", self.identity_entries) if self.identity_entries else IdentityMap()
        )
        return score_project(result, self._answer, identity)


class Strategy(Protocol):
    """One fresh instance is made for every fold, inside that fold's isolated process."""

    def fit(self, fold: FoldData) -> None: ...

    def predict(self, fold: FoldData) -> PredictionResult: ...
