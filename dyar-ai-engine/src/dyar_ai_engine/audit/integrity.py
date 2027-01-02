"""Verify a private Drive manifest against local files. No target parsing."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from dyar_ai_engine.drive.checksums import sha256_file
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.schema.manifest import DatasetManifest


@dataclass
class IntegrityResult:
    checked: int = 0
    matched: int = 0
    missing: int = 0
    mismatched: int = 0
    skipped_not_downloaded: int = 0
    errors: list[str] | None = None

    def __post_init__(self) -> None:
        if self.errors is None:
            self.errors = []


def load_latest_manifest(artifact_root: Path) -> DatasetManifest | None:
    path = artifact_root / "manifests" / "dataset-manifest-latest.json"
    if not path.is_file():
        return None
    payload = json.loads(path.read_text(encoding="utf-8"))
    return DatasetManifest.model_validate(payload)


def verify_manifest(
    manifest: DatasetManifest,
    *,
    data_root: Path | None = None,
    skip_folder: str | None = None,
) -> IntegrityResult:
    result = IntegrityResult()
    root = Path(data_root or manifest.roots.data_root)
    tree = dataset_tree_root(root, manifest.source.folder_id)
    for entry in manifest.entries:
        if skip_folder and entry.relative_path.split("/", 1)[0] == skip_folder:
            continue
        if entry.status not in {"downloaded", "resumed"}:
            result.skipped_not_downloaded += 1
            continue
        result.checked += 1
        path = tree / Path(*Path(entry.relative_path).parts)
        if not path.is_file():
            result.missing += 1
            result.errors.append(f"missing {entry.file_id}")
            continue
        digest = sha256_file(path)
        size = path.stat().st_size
        if entry.local_sha256 and digest != entry.local_sha256:
            result.mismatched += 1
            result.errors.append(f"sha256 mismatch {entry.file_id}")
            continue
        if entry.local_bytes is not None and size != entry.local_bytes:
            result.mismatched += 1
            result.errors.append(f"size mismatch {entry.file_id}")
            continue
        result.matched += 1
    return result
