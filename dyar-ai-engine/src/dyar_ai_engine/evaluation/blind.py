"""One-time blind evaluation. Stages cannot run out of order."""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import stat
from datetime import UTC, datetime
from pathlib import Path

from dyar_ai_engine.audit.identity import anonymous_project_id
from dyar_ai_engine.audit.roles import TARGET_ROLES, FileRole, classify_role, is_post_construction
from dyar_ai_engine.etl.versions import resolve_etl_version
from dyar_ai_engine.evaluation.errors import LeakageError, ProtocolError
from dyar_ai_engine.evaluation.fold import FoldData, ProjectDocuments
from dyar_ai_engine.evaluation.guards import check_split, materialize_tables
from dyar_ai_engine.evaluation.harness import _fit_predict
from dyar_ai_engine.evaluation.identity import IdentityMap
from dyar_ai_engine.evaluation.isolation import run_isolated
from dyar_ai_engine.evaluation.metrics import score_project
from dyar_ai_engine.evaluation.protocol import PROTOCOL_VERSION, assert_frozen
from dyar_ai_engine.evaluation.reconcile import reconcile_project
from dyar_ai_engine.evaluation.strategies import _default
from dyar_ai_engine.evaluation.targets import PRIMARY_RULE, fingerprint, load_targets
from dyar_ai_engine.mvp.excel_out import write_prediction_workbooks
from dyar_ai_engine.mvp.types import PredictionResult

STAGES = ("VERIFY", "INPUTS", "PREDICT", "SEAL", "UNSEAL", "REPORT")
ADMITTED = {FileRole.PROJECT_INFO, FileRole.PDF_2D, FileRole.PDF_3D}
DATASET_ID = "drive-real"


def run_dir(root: Path) -> Path:
    path = root / "blind"
    path.mkdir(parents=True, exist_ok=True)
    return path


def verify(
    root: Path,
    manifest_path: Path,
    *,
    rehearsal: bool = False,
    artifact_root: Path | None = None,
) -> dict[str, object]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    _require_manifest(manifest)
    commit = _commit()
    if manifest["commit"] != commit:
        raise ProtocolError("the working tree commit does not match the freeze manifest")
    if _dirty() and not rehearsal:
        raise ProtocolError("the working tree is not clean")
    protocol = assert_frozen()
    if manifest["metric_definitions"] != protocol:
        raise ProtocolError("metric definitions do not match the freeze manifest")
    base = artifact_root or root
    for name, expected in manifest["artifacts"].items():
        path = base / name
        if not path.exists() or _hash(path) != expected:
            raise ProtocolError(f"artifact hash mismatch: {name}")
    state = {
        "stage": "VERIFY",
        "commit": commit,
        "protocol_version": PROTOCOL_VERSION,
        "protocol_hash": protocol,
        "manifest_sha256": _hash(manifest_path),
        "etl_version": resolve_etl_version(manifest.get("etl_version")),
    }
    _write_state(root, state)
    return state


def admit_inputs(root: Path, project_dir: Path, *, project_id: str) -> dict[str, object]:
    state = _state(root)
    _expect(state, "VERIFY")
    admitted: list[dict[str, str]] = []
    refused: list[dict[str, str]] = []
    inputs = run_dir(root) / "inputs"
    if inputs.exists():
        shutil.rmtree(inputs)
    inputs.mkdir()
    for path in sorted(project_dir.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(project_dir).as_posix()
        role = classify_role(relative)
        anon = anonymous_project_id(DATASET_ID, relative)
        blocked = (
            role in TARGET_ROLES
            or role is FileRole.SCHEDULE
            or is_post_construction(relative)
            or role not in ADMITTED
            or path.suffix.lower() not in {".pdf", ".txt", ".md"}
            or _looks_like_target(path)
        )
        decision = "refuse" if blocked else _classify_pdf(path)
        if decision != "admit":
            reason = (
                "needs owner confirmation"
                if decision == "confirm"
                else "not a pre-construction input"
            )
            refused.append({"id": anon, "reason": reason})
            continue
        target = inputs / f"{anon}{path.suffix.lower()}"
        shutil.copyfile(path, target)
        admitted.append({"id": anon, "role": role.value, "path": target.name})
    if not admitted:
        raise ProtocolError("no pre-construction input was admitted")
    state.update(stage="INPUTS", project_id=project_id, admitted=admitted, refused=refused)
    _write_state(root, state)
    return {"admitted": len(admitted), "refused": refused}


def predict(root: Path, *, artifact_root: Path, train_ids: tuple[str, ...]) -> dict[str, object]:
    state = _state(root)
    _expect(state, "INPUTS")
    project_id = str(state["project_id"])
    check_split(train_ids, project_id, locked_id=None)
    version = str(state["etl_version"])
    fold_root = run_dir(root) / "fold"
    if fold_root.exists():
        shutil.rmtree(fold_root)
    materialize_tables(
        artifact_root / "etl" / version,
        fold_root / "etl" / version,
        excluded={project_id},
    )
    docs = _documents(run_dir(root) / "inputs", state["admitted"])
    fold = FoldData(
        project_id=project_id,
        train_ids=train_ids,
        artifact_root=fold_root,
        documents=docs,
        train_documents={},
        etl_version=version,
    )
    isolated = run_isolated(
        _fit_predict,
        (_default, fold),
        read=[fold_root, run_dir(root) / "inputs"],
        write=[fold_root],
        forbidden=[artifact_root, run_dir(root) / "targets"],
    )
    result = isolated.value
    prediction = run_dir(root) / "prediction.json"
    prediction.write_text(result.model_dump_json(indent=2) + "\n", encoding="utf-8")
    state.update(
        stage="PREDICT",
        prediction_sha256=_hash(prediction),
        seconds=isolated.seconds,
        peak_memory_mb=isolated.peak_memory_mb,
        isolation=isolated.isolation,
    )
    _write_state(root, state)
    return {"prediction_sha256": state["prediction_sha256"], "lines": len(result.lines)}


def seal(root: Path) -> dict[str, object]:
    state = _state(root)
    _expect(state, "PREDICT")
    prediction = run_dir(root) / "prediction.json"
    if _hash(prediction) != state["prediction_sha256"]:
        raise ProtocolError("the prediction changed before it was sealed")
    record = {
        "sealed_at": datetime.now(UTC).isoformat(),
        "prediction_sha256": state["prediction_sha256"],
        "commit": state["commit"],
        "protocol_hash": state["protocol_hash"],
    }
    seal_path = run_dir(root) / "seal.json"
    seal_path.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    for path in (prediction, seal_path):
        path.chmod(stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
    state.update(stage="SEAL", seal=record)
    _write_state(root, state)
    return record


def unseal_and_compare(root: Path, *, artifact_root: Path, confirm: bool) -> dict[str, object]:
    if not confirm:
        raise ProtocolError("comparison needs an explicit confirmation flag")
    state = _state(root)
    marker = run_dir(root) / "compared.marker"
    if marker.exists():
        raise ProtocolError("this sealed prediction has already been compared")
    _expect(state, "SEAL")
    prediction = run_dir(root) / "prediction.json"
    seal_path = run_dir(root) / "seal.json"
    if _hash(prediction) != state["prediction_sha256"]:
        raise ProtocolError("the sealed prediction was changed")
    if json.loads(seal_path.read_text(encoding="utf-8"))["prediction_sha256"] != _hash(prediction):
        raise ProtocolError("the seal does not match the prediction")
    version = str(state["etl_version"])
    targets = load_targets(artifact_root, etl_version=version, rule=PRIMARY_RULE)
    project_id = str(state["project_id"])
    if project_id not in targets:
        raise ProtocolError("targets for the sealed project are not available")
    result = PredictionResult.model_validate_json(prediction.read_text(encoding="utf-8"))
    scored = score_project(result, targets[project_id], IdentityMap())
    scored["certificate"] = reconcile_project(
        result, artifact_root=artifact_root, project_id=project_id, etl_version=version
    )
    scored["target_fingerprint"] = fingerprint(
        {project_id: targets[project_id]}, etl_version=version, rule=PRIMARY_RULE
    )
    comparison = run_dir(root) / "comparison.json"
    comparison.write_text(json.dumps(scored, indent=2, default=str) + "\n", encoding="utf-8")
    marker.write_text(state["prediction_sha256"] + "\n", encoding="utf-8")
    state.update(stage="UNSEAL", comparison_sha256=_hash(comparison))
    _write_state(root, state)
    return scored


def report(root: Path) -> dict[str, object]:
    state = _state(root)
    _expect(state, "UNSEAL")
    comparison = json.loads((run_dir(root) / "comparison.json").read_text(encoding="utf-8"))
    result = PredictionResult.model_validate_json(
        (run_dir(root) / "prediction.json").read_text(encoding="utf-8")
    )
    books = write_prediction_workbooks(result, run_dir(root) / "workbooks")
    payload = {
        "stage": "REPORT",
        "metrics": comparison,
        "workbooks": {name: str(path) for name, path in books.items()},
        "runtime": {
            "seconds": state.get("seconds"),
            "peak_memory_mb": state.get("peak_memory_mb"),
            "isolation": state.get("isolation"),
        },
        "unsupported": _unsupported(comparison),
    }
    (run_dir(root) / "report.json").write_text(
        json.dumps(payload, indent=2, default=str) + "\n", encoding="utf-8"
    )
    state["stage"] = "REPORT"
    _write_state(root, state)
    return payload


def fetch_inputs(root: Path, source: Path, *, certificate: bool) -> None:
    """Copy files for a later blind run. The certificate is refused until a seal exists."""
    state = _state(root) if (run_dir(root) / "state.json").exists() else {"stage": ""}
    if certificate and state.get("stage") not in {"SEAL", "UNSEAL", "REPORT"}:
        raise LeakageError(
            "the certificate workbook is admitted only after the predictions are sealed"
        )
    destination = run_dir(root) / ("targets" if certificate else "fetched")
    destination.mkdir(parents=True, exist_ok=True)
    for path in sorted(source.rglob("*")):
        if path.is_file():
            shutil.copyfile(path, destination / path.name)


_DIMENSION = re.compile(r"\d+(?:[.,]\d+)?")
_TARGET_MARKERS = (
    "boq",
    "bill of quantities",
    "مستخلص",
    "كميه التعاقد",
    "كمية التعاقد",
    "payment certificate",
    "شهادة دفع",
)


def _looks_like_target(path: Path) -> bool:
    """Refuse spreadsheets and text whose content looks like a BOQ or certificate."""
    suffix = path.suffix.lower()
    if suffix in {".xlsx", ".xlsm", ".xls", ".csv"}:
        return True
    if suffix not in {".txt", ".md"}:
        return False
    folded = path.read_text(encoding="utf-8", errors="ignore").casefold()
    return any(marker in folded for marker in _TARGET_MARKERS)


def _classify_pdf(path: Path) -> str:
    """Admit a plan or design deck. A scan or an unreadable PDF is left for the owner."""
    if path.suffix.lower() != ".pdf":
        return "admit"
    try:
        from pypdf import PdfReader

        reader = PdfReader(str(path), strict=False)
        pages = list(reader.pages)
    except Exception:
        return "confirm"
    if not pages:
        return "confirm"
    texts = []
    segments = 0
    images = 0
    image_pages = 0
    for index, page in enumerate(pages[:8]):
        try:
            text = page.extract_text() or ""
        except Exception:
            return "confirm"
        texts.append(text)
        images_here = _image_count(page)
        images += images_here
        image_pages += int(images_here > 0)
        segments += _segment_count(path, index)
    blob = "\n".join(texts)
    if any(marker in blob.casefold() for marker in _TARGET_MARKERS):
        return "refuse"
    text_chars = sum(len(text.strip()) for text in texts)
    dimensions = len(_DIMENSION.findall(blob))
    plan = segments >= 200 or (segments >= 40 and dimensions >= 3)
    # A design deck has renders and some drawing marks. A scan has images and no lines.
    deck = len(pages) >= 8 and image_pages >= 4 and segments >= 40 and text_chars < 400
    if plan or deck:
        return "admit"
    return "confirm"


def _image_count(page: object) -> int:
    try:
        return len(page.images)  # type: ignore[attr-defined]
    except Exception:
        return 0


def _segment_count(path: Path, page_index: int) -> int:
    try:
        from dyar_ai_engine.drawing.pdf_vectors import extract_segments

        return len(extract_segments(path, page_index))
    except Exception:
        return 0


def _documents(inputs: Path, admitted: list[dict[str, str]]) -> ProjectDocuments:
    drawing = design = info = None
    pdfs = []
    for item in admitted:
        path = inputs / item["path"]
        if item["role"] == FileRole.PDF_2D.value and drawing is None:
            drawing = path
        elif item["role"] == FileRole.PDF_3D.value and design is None:
            design = path
        elif item["role"] == FileRole.PROJECT_INFO.value and info is None:
            info = path
        if path.suffix.lower() == ".pdf":
            pdfs.append(path)
    return ProjectDocuments(drawing=drawing, design=design, info=info, pdfs=tuple(pdfs))


def _unsupported(comparison: dict[str, object]) -> list[str]:
    notes = []
    certificate = comparison.get("certificate") or {}
    if not certificate.get("supported"):
        notes.append(str(certificate.get("reason") or "certificate reconciliation unsupported"))
    return notes


def _require_manifest(manifest: dict[str, object]) -> None:
    needed = {"commit", "metric_definitions", "artifacts", "etl_version"}
    missing = needed - set(manifest)
    if missing:
        raise ProtocolError(f"freeze manifest is missing {sorted(missing)}")


def _state(root: Path) -> dict[str, object]:
    path = run_dir(root) / "state.json"
    if not path.is_file():
        raise ProtocolError("VERIFY has not been run")
    return json.loads(path.read_text(encoding="utf-8"))


def _write_state(root: Path, state: dict[str, object]) -> None:
    (run_dir(root) / "state.json").write_text(
        json.dumps(state, indent=2, default=str) + "\n", encoding="utf-8"
    )


def _expect(state: dict[str, object], stage: str) -> None:
    if state.get("stage") != stage:
        raise ProtocolError(f"expected stage {stage}, found {state.get('stage')}")


def _hash(path: Path) -> str:
    digest = hashlib.sha256()
    if path.is_dir():
        for item in sorted(entry for entry in path.rglob("*") if entry.is_file()):
            digest.update(item.relative_to(path).as_posix().encode() + b"\0")
            digest.update(_hash(item).encode())
        return digest.hexdigest()
    digest.update(path.read_bytes())
    return digest.hexdigest()


def _commit() -> str:
    import subprocess

    return subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()


def _dirty() -> bool:
    import subprocess

    status = subprocess.check_output(["git", "status", "--porcelain"], text=True)
    return bool(status.strip())
