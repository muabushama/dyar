"""Stable anonymous project IDs. Derived from dataset id + folder path, not targets."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from pathlib import Path

from dyar_ai_engine.audit.roles import (
    NON_PROJECT_FOLDERS,
    FileRole,
    classify_role,
    guess_mime,
    is_post_construction,
)
from dyar_ai_engine.drive.checksums import sha256_file


def anonymous_project_id(dataset_id: str, project_relative: str) -> str:
    digest = hashlib.sha256()
    digest.update(dataset_id.encode("utf-8"))
    digest.update(b"\0")
    digest.update(project_relative.encode("utf-8"))
    return f"anon-{digest.hexdigest()[:12]}"


@dataclass
class ProjectFile:
    relative_path: str
    path: Path
    role: FileRole
    mime_type: str
    size: int
    sha256: str
    post_construction: bool = False


@dataclass
class ProjectRecord:
    anon_id: str
    relative_path: str
    files: list[ProjectFile] = field(default_factory=list)
    duplicate_of: str | None = None
    complete: bool = False
    holdout: bool = False

    @property
    def roles(self) -> set[FileRole]:
        return {item.role for item in self.files}


def list_project_folders(tree_root: Path) -> list[Path]:
    if not tree_root.is_dir():
        return []
    return sorted(
        (
            path
            for path in tree_root.iterdir()
            if path.is_dir() and path.name.strip().lower() not in NON_PROJECT_FOLDERS
        ),
        key=lambda p: p.name,
    )


def collect_unsealed_projects(
    tree_root: Path, *, dataset_id: str, sealed_ids: set[str]
) -> list[ProjectRecord]:
    """Collect projects, skipping sealed ones before any of their files is listed or hashed."""
    return [
        collect_project(tree_root, folder, dataset_id=dataset_id)
        for folder in list_project_folders(tree_root)
        if anonymous_project_id(dataset_id, folder.relative_to(tree_root).as_posix())
        not in sealed_ids
    ]


def collect_project(
    tree_root: Path,
    project_dir: Path,
    *,
    dataset_id: str,
) -> ProjectRecord:
    relative = project_dir.relative_to(tree_root).as_posix()
    record = ProjectRecord(
        anon_id=anonymous_project_id(dataset_id, relative),
        relative_path=relative,
    )
    for path in sorted(project_dir.rglob("*")):
        if not path.is_file():
            continue
        if path.name.endswith(".partial"):
            continue
        rel = path.relative_to(tree_root).as_posix()
        mime = guess_mime(rel)
        record.files.append(
            ProjectFile(
                relative_path=rel,
                path=path,
                role=classify_role(rel, mime),
                mime_type=mime,
                size=path.stat().st_size,
                sha256=sha256_file(path),
                post_construction=is_post_construction(rel),
            )
        )
    return record
