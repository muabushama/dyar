"""Incremental archive of completed DYAR projects. Uploads never start training."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.audit.identity import anonymous_project_id
from dyar_ai_engine.estimator.intake import (
    MAX_BOOK_BYTES,
    MAX_PDF_BYTES,
    MAX_TEXT_BYTES,
    Upload,
    display_name,
    sniff,
)
from dyar_ai_engine.estimator.known_projects import holdout_id
from dyar_ai_engine.estimator.storage import now_utc, private_directory, write_private
from dyar_ai_engine.estimator.types import EstimatorError

DATASET_VERSION = "v11"
INDEX_FILE = "index.json"
META_FILE = "meta.json"
RESERVED_FILE = "reserved-unseen.json"
INPUT_ROLES = ("info", "drawing", "design", "spec")
TARGET_ROLES = ("boq", "executed", "certificate", "prices")
Role = Literal[
    "info", "drawing", "design", "spec", "boq", "executed", "certificate", "prices"
]
_ROLE_AR: dict[str, str] = {
    "info": "بيانات المشروع الأصلية",
    "drawing": "مخططات ثنائية الأبعاد",
    "design": "تصميم داخلي قائم",
    "spec": "مواصفات معتمدة",
    "boq": "جدول كميات معتمد",
    "executed": "كميات منفذة",
    "certificate": "مستخلص ختامي",
    "prices": "أسعار ومواصفات معتمدة",
}
_ALLOWED: dict[str, frozenset[str]] = {
    "info": frozenset({"pdf", "txt"}),
    "drawing": frozenset({"pdf"}),
    "design": frozenset({"pdf"}),
    "spec": frozenset({"pdf", "txt"}),
    "boq": frozenset({"xlsx", "pdf"}),
    "executed": frozenset({"xlsx", "pdf", "txt"}),
    "certificate": frozenset({"xlsx", "pdf"}),
    "prices": frozenset({"xlsx", "pdf", "txt"}),
}
_ID = re.compile(r"^[a-z0-9][a-z0-9-]{7,63}$")


class DatasetFile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Role
    group: Literal["input", "target"]
    display_name: str
    stored_name: str
    sha256: str
    size: int


class DatasetProject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.1.0"
    dataset_version: str = DATASET_VERSION
    project_id: str
    project_name: str
    identity_hash: str
    created_at: str
    files: list[DatasetFile] = Field(default_factory=list)
    completeness: dict[str, bool] = Field(default_factory=dict)
    duplicate_of: str | None = None
    labels_approved: bool = False
    labels_approved_at: str | None = None
    labels_reason: str = ""
    auto_retrain: bool = False
    holdout_excluded: bool = True


class DatasetIndex(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.1.0"
    dataset_version: str = DATASET_VERSION
    projects: list[str] = Field(default_factory=list)
    reserved_unseen: str = "next_independent_project_not_ninth"


def dataset_root(artifact_root: Path) -> Path:
    return private_directory(artifact_root / "dataset" / DATASET_VERSION)


def load_index(artifact_root: Path) -> DatasetIndex:
    path = dataset_root(artifact_root) / INDEX_FILE
    if not path.is_file():
        return DatasetIndex()
    return DatasetIndex.model_validate_json(path.read_text(encoding="utf-8"))


def list_projects(artifact_root: Path) -> list[DatasetProject]:
    root = dataset_root(artifact_root)
    found: list[DatasetProject] = []
    for project_id in load_index(artifact_root).projects:
        meta = root / "projects" / project_id / META_FILE
        if meta.is_file():
            found.append(DatasetProject.model_validate_json(meta.read_text(encoding="utf-8")))
    return found


def add_project(
    artifact_root: Path,
    *,
    project_name: str,
    uploads: dict[Role, list[Upload]],
    requested_id: str | None = None,
) -> DatasetProject:
    name = project_name.strip()
    if not name:
        raise EstimatorError("اسم المشروع مطلوب.")
    files: list[tuple[Role, Upload]] = []
    for role, items in uploads.items():
        for upload in items:
            files.append((role, upload))
    if not files:
        raise EstimatorError("ارفع ملفات المشروع المكتمل.")
    staged: list[DatasetFile] = []
    blobs: list[tuple[Role, bytes, str, str]] = []
    for role, upload in files:
        display = display_name(upload.name)
        kind = _kind(role, display, upload.data)
        digest = hashlib.sha256(upload.data).hexdigest()
        stored = f"{role}-{digest[:12]}.{kind}"
        staged.append(
            DatasetFile(
                role=role,
                group="input" if role in INPUT_ROLES else "target",
                display_name=display,
                stored_name=stored,
                sha256=digest,
                size=len(upload.data),
            )
        )
        blobs.append((role, upload.data, stored, digest))
    identity = _identity(name, staged)
    locked = holdout_id(artifact_root)
    if locked and identity == locked:
        raise EstimatorError("هذا المشروع هو مشروع التقييم التاريخي المحجوز ولا يُضاف إلى التدريب.")
    if requested_id:
        if not _ID.fullmatch(requested_id):
            raise EstimatorError("رمز المشروع غير صالح.")
        project_id = requested_id
        if locked and project_id == locked:
            raise EstimatorError("رمز المشروع المحجوز للتقييم النهائي مرفوض.")
    else:
        project_id = anonymous_project_id(DATASET_VERSION, identity)
        if locked and project_id == locked:
            raise EstimatorError("هذا المشروع يطابق مشروع التقييم التاريخي المحجوز.")
    duplicate = _duplicate(artifact_root, identity, {item.sha256 for item in staged})
    if duplicate == project_id:
        raise EstimatorError("هذا المشروع موجود مسبقاً في الأرشيف.")
    completeness = {
        "info": any(item.role == "info" for item in staged),
        "drawing": any(item.role == "drawing" for item in staged),
        "design": any(item.role == "design" for item in staged),
        "approved_boq": any(item.role == "boq" for item in staged),
        "executed": any(item.role == "executed" for item in staged),
        "certificate": any(item.role == "certificate" for item in staged),
        "prices": any(item.role == "prices" for item in staged),
        "preconstruction_present": any(item.group == "input" for item in staged),
        "targets_present": any(item.group == "target" for item in staged),
        "complete_for_archive": any(item.role in {"drawing", "design", "info"} for item in staged)
        and any(item.role == "boq" for item in staged),
    }
    if not completeness["preconstruction_present"]:
        raise EstimatorError("يلزم ملف مدخل قبل التنفيذ (بيانات أو مخطط أو تصميم أو مواصفات).")
    if not completeness["targets_present"]:
        raise EstimatorError(
            "يلزم ملف هدف واحد على الأقل (جدول كميات أو كميات منفذة أو مستخلص أو أسعار)."
        )
    record = DatasetProject(
        project_id=project_id,
        project_name=name,
        identity_hash=identity,
        created_at=now_utc(),
        files=staged,
        completeness=completeness,
        duplicate_of=duplicate,
        labels_approved=False,
        auto_retrain=False,
    )
    directory = private_directory(dataset_root(artifact_root) / "projects" / project_id)
    private_directory(directory / "inputs")
    private_directory(directory / "targets")
    for role, data, stored, _digest in blobs:
        folder = "inputs" if role in INPUT_ROLES else "targets"
        write_private(directory / folder / stored, data)
    write_private(directory / META_FILE, (record.model_dump_json(indent=2) + "\n").encode("utf-8"))
    index = load_index(artifact_root)
    if project_id not in index.projects:
        index.projects.append(project_id)
    _write_index(artifact_root, index)
    write_reserved(artifact_root)
    return record


def approve_labels(
    artifact_root: Path, project_id: str, *, reason: str, approve: bool = True
) -> DatasetProject:
    record = load_project(artifact_root, project_id)
    if not record.completeness.get("complete_for_archive"):
        raise EstimatorError(
            "لا يُعتمد التدريب قبل اكتمال المدخلات قبل التنفيذ وجدول الكميات المعتمد."
        )
    if not reason.strip():
        raise EstimatorError("سبب اعتماد أو سحب تسميات التدريب مطلوب.")
    updated = record.model_copy(
        update={
            "labels_approved": approve,
            "labels_approved_at": now_utc() if approve else None,
            "labels_reason": reason.strip(),
            "auto_retrain": False,
        }
    )
    path = dataset_root(artifact_root) / "projects" / project_id / META_FILE
    write_private(path, (updated.model_dump_json(indent=2) + "\n").encode("utf-8"))
    return updated


def load_project(artifact_root: Path, project_id: str) -> DatasetProject:
    path = dataset_root(artifact_root) / "projects" / project_id / META_FILE
    if not path.is_file():
        raise EstimatorError("المشروع غير موجود في الأرشيف.")
    return DatasetProject.model_validate_json(path.read_text(encoding="utf-8"))


def training_eligible(artifact_root: Path) -> list[DatasetProject]:
    locked = holdout_id(artifact_root)
    return [
        item
        for item in list_projects(artifact_root)
        if item.labels_approved
        and item.duplicate_of is None
        and item.project_id != locked
        and item.identity_hash != locked
    ]


def write_reserved(artifact_root: Path) -> dict[str, object]:
    locked = holdout_id(artifact_root)
    payload = {
        "historical_blind_project": locked,
        "historical_blind_preserved": True,
        "do_not_train_or_tune_on_historical_blind": True,
        "next_independent_evaluation": "reserved_unseen_project_not_the_ninth",
        "protocol": "eval-2",
        "note": "The original ninth project stays a historical blind result. "
        "A genuinely new unseen project is required for the next evaluation.",
    }
    write_private(
        dataset_root(artifact_root) / RESERVED_FILE,
        (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8"),
    )
    return payload


def _kind(role: Role, name: str, data: bytes) -> str:
    if not data:
        raise EstimatorError(f"الملف فارغ: {name}")
    kind = sniff(data)
    if kind not in _ALLOWED[role]:
        wanted = " أو ".join(sorted(item.upper() for item in _ALLOWED[role]))
        raise EstimatorError(
            f"محتوى الملف «{name}» ليس من النوع المطلوب في خانة {_ROLE_AR[role]}. "
            f"المسموح: {wanted}."
        )
    limit = {"pdf": MAX_PDF_BYTES, "txt": MAX_TEXT_BYTES}.get(kind, MAX_BOOK_BYTES)
    if len(data) > limit:
        raise EstimatorError(f"حجم الملف «{name}» أكبر من الحد المسموح.")
    return kind


def _identity(name: str, files: list[DatasetFile]) -> str:
    material = json.dumps(
        {
            "name": " ".join(name.split()).casefold(),
            "files": sorted(item.sha256 for item in files),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def _duplicate(artifact_root: Path, identity: str, hashes: set[str]) -> str | None:
    for item in list_projects(artifact_root):
        if item.identity_hash == identity:
            return item.project_id
        if hashes & {file.sha256 for file in item.files} == hashes and hashes:
            return item.project_id
    return None


def _write_index(artifact_root: Path, index: DatasetIndex) -> None:
    write_private(
        dataset_root(artifact_root) / INDEX_FILE,
        (index.model_dump_json(indent=2) + "\n").encode("utf-8"),
    )
