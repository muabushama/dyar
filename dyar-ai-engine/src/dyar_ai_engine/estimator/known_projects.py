"""Recognise uploads that belong to a dataset project, using manifest metadata only.

A development project is then left out of its own history. The locked project is refused.
Only the saved manifest is read: no project folder is listed or opened.
"""

from __future__ import annotations

import json
from pathlib import Path, PurePosixPath

from dyar_ai_engine.audit.identity import anonymous_project_id
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.estimator.intake import StagedFile
from dyar_ai_engine.estimator.types import EstimatorError

MANIFEST = Path("manifests") / "dataset-manifest-latest.json"
DATASET_ID = "drive-real"


def holdout_id(artifact_root: Path) -> str | None:
    lock = load_holdout_lock(artifact_root)
    return str(lock["anon_id"]) if lock else None


def development_ids(artifact_root: Path) -> list[str]:
    lock = load_holdout_lock(artifact_root) or {}
    found = lock.get("development_anon_ids")
    return [str(item) for item in found] if isinstance(found, list) else []


def resolve_exclusion(
    artifact_root: Path, staged: list[StagedFile], requested: str | None
) -> str | None:
    """Project to leave out of history, or None when the uploads are not from the dataset."""
    locked = holdout_id(artifact_root)
    if requested is not None and requested == locked:
        raise EstimatorError("هذا المشروع محجوز للتقييم النهائي ولا يمكن استخدامه.")
    if requested is not None and requested not in development_ids(artifact_root):
        raise EstimatorError("رمز المشروع المطلوب استبعاده غير معروف.")
    owners = _owners(artifact_root)
    matches: set[str] = set()
    for item in staged:
        matches |= owners.get(item.document.sha256, set()) | owners.get(item.md5, set())
    if locked is not None and locked in matches:
        raise EstimatorError("أحد الملفات يخص المشروع المحجوز للتقييم النهائي، ولا يمكن استخدامه.")
    if requested is not None:
        if matches - {requested}:
            raise EstimatorError("الملفات المرفوعة تخص مشروعاً غير المشروع المطلوب استبعاده.")
        return requested
    if len(matches) > 1:
        raise EstimatorError("الملفات المرفوعة تخص أكثر من مشروع سابق. ارفع ملفات مشروع واحد.")
    return next(iter(matches), None)


def _owners(artifact_root: Path) -> dict[str, set[str]]:
    path = artifact_root / MANIFEST
    if not path.is_file():
        return {}
    owners: dict[str, set[str]] = {}
    for entry in json.loads(path.read_text(encoding="utf-8")).get("entries", []):
        parts = PurePosixPath(str(entry.get("relative_path") or "")).parts
        if len(parts) < 2 or parts[0].strip().casefold() == "template":
            continue
        owner = anonymous_project_id(DATASET_ID, parts[0])
        for name in ("local_sha256", "sha256_checksum", "md5_checksum"):
            if entry.get(name):
                owners.setdefault(str(entry[name]), set()).add(owner)
    return owners
