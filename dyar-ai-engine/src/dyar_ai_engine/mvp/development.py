"""Development project listing. The locked project is refused before any of its files is touched."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.audit.identity import (
    ProjectRecord,
    anonymous_project_id,
    collect_project,
    list_project_folders,
)
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.drive.sync import dataset_tree_root

DATASET_ID = "drive-real"


class HoldoutLockError(RuntimeError):
    """Without a usable lock the sealed project cannot be told apart, so nothing may be read."""


def require_holdout_id(artifact_root: Path) -> str:
    lock = load_holdout_lock(artifact_root)
    holdout_id = lock.get("anon_id") if lock else None
    if not isinstance(holdout_id, str) or not holdout_id.strip():
        raise HoldoutLockError("holdout lock missing or has no project id; refusing to read data")
    return holdout_id


def collect_development_projects(
    data_root: Path, drive_folder_id: str, holdout_id: str | None
) -> list[ProjectRecord]:
    """Ids come from folder names alone, so the sealed folder is never listed, hashed or opened."""
    if not holdout_id:
        raise HoldoutLockError("a locked project id is required before reading project folders")
    tree = dataset_tree_root(data_root, drive_folder_id)
    return [
        collect_project(tree, folder, dataset_id=DATASET_ID)
        for folder in list_project_folders(tree)
        if anonymous_project_id(DATASET_ID, folder.relative_to(tree).as_posix()) != holdout_id
    ]
