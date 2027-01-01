"""Development projects by explicit id. Never lists or hashes any other project folder."""

from __future__ import annotations

import json
from collections.abc import Sequence
from pathlib import Path

import pandas as pd

from dyar_ai_engine.audit.identity import ProjectRecord, anonymous_project_id, collect_project
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.etl.versions import etl_root
from dyar_ai_engine.mvp.development import DATASET_ID, require_holdout_id


def development_ids(artifact_root: Path) -> tuple[str, ...]:
    holdout_id = require_holdout_id(artifact_root)
    listed = (load_holdout_lock(artifact_root) or {}).get("development_anon_ids") or []
    chosen = tuple(sorted(str(item) for item in listed))  # type: ignore[union-attr]
    if holdout_id in chosen or not chosen:
        raise RuntimeError("development list is empty or contains the locked project")
    return chosen


def read_table(artifact_root: Path, name: str, ids: Sequence[str]) -> pd.DataFrame:
    """Rows of the given projects only, filtered while reading."""
    path = etl_root(artifact_root) / f"{name}.parquet"
    return pd.read_parquet(path, filters=[("anon_id", "in", list(ids))])


def read_catalog(artifact_root: Path, contracted: pd.DataFrame) -> pd.DataFrame:
    path = etl_root(artifact_root) / "boq_catalog.parquet"
    keys = sorted(set(contracted["catalog_key"]))
    return pd.read_parquet(path, filters=[("catalog_key", "in", keys)])


def development_records(
    tree: Path, artifact_root: Path, ids: Sequence[str]
) -> list[ProjectRecord]:
    """Open each development folder by its recorded path instead of scanning the tree."""
    allowed = set(development_ids(artifact_root))
    if not set(ids) <= allowed:
        raise RuntimeError("requested project is not in the development list")
    table = read_table(artifact_root, "projects", ids)
    records = []
    for row in table.to_dict("records"):
        relative = str(row["relative_path"])
        if anonymous_project_id(DATASET_ID, relative) != row["anon_id"]:
            raise RuntimeError("project path does not match its anonymous id")
        records.append(collect_project(tree, tree / relative, dataset_id=DATASET_ID))
    if {record.anon_id for record in records} != set(ids):
        raise RuntimeError("a development project folder is missing")
    return sorted(records, key=lambda record: record.anon_id)


def write_json(path: Path, payload: object) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, indent=2, default=str)
    path.write_text(text + "\n", encoding="utf-8")
    return path
