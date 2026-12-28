"""Leave-one-development-project experiment. Save prediction before labels."""

from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.audit.identity import collect_project, list_project_folders
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.mvp.excel_out import write_comparison
from dyar_ai_engine.mvp.predict import PredictRun, run_predict


@dataclass
class ExperimentMetrics:
    predicted_items: int
    actual_items: int
    matched: int
    predicted_only: int
    actual_only: int
    quantity_abs_errors: int
    unresolved: int
    coverage: str
    arithmetic_ok: bool
    layout_knowledge_leak: bool


def run_experiment(
    *,
    data_root: Path,
    artifact_root: Path,
    drive_folder_id: str,
) -> tuple[PredictRun, ExperimentMetrics, Path]:
    lock = load_holdout_lock(artifact_root)
    holdout_id = str(lock["anon_id"]) if lock else None
    tree = dataset_tree_root(data_root, drive_folder_id)
    records = [
        collect_project(tree, folder, dataset_id="drive-real")
        for folder in list_project_folders(tree)
    ]
    candidates = [
        rec
        for rec in records
        if rec.anon_id != holdout_id
        and FileRole.PDF_2D in rec.roles
        and FileRole.XLSX_CERTIFICATE in rec.roles
    ]
    if not candidates:
        candidates = [rec for rec in records if rec.anon_id != holdout_id]
    if not candidates:
        raise RuntimeError("no development project available for experiment")
    target = sorted(
        candidates,
        key=lambda rec: (
            FileRole.PDF_3D in rec.roles,
            FileRole.PDF_2D in rec.roles,
            rec.complete,
            rec.anon_id,
        ),
        reverse=True,
    )[0]
    drawing = next((item.path for item in target.files if item.role is FileRole.PDF_2D), None)
    design = next((item.path for item in target.files if item.role is FileRole.PDF_3D), None)
    info = next((item.path for item in target.files if item.role is FileRole.PROJECT_INFO), None)
    run = run_predict(
        artifact_root=artifact_root,
        drawing=drawing,
        design=design,
        info=info,
        exclude_anon_id=target.anon_id,
        holdout_anon_id=holdout_id,
    )
    pred_hash = json.loads((run.directory / "run-meta.json").read_text(encoding="utf-8"))[
        "prediction_sha256"
    ]
    actual = _actual_rows(artifact_root, target.anon_id)
    comparison = write_comparison(run.result, actual, run.directory)
    metrics = _metrics(run, actual, pred_hash)
    payload = {
        "target_anon_id": target.anon_id,
        "holdout_anon_id": holdout_id,
        "prediction_sha256": pred_hash,
        "metrics": metrics.__dict__,
        "layout_knowledge_leak": True,
        "layout_knowledge_note": (
            "Parsers and taxonomy were developed on all eight development projects; "
            "this experiment excludes the target certificate from retrieval and labels "
            "were loaded only after prediction save."
        ),
        "comparison": str(comparison),
    }
    (run.directory / "experiment.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n",
        encoding="utf-8",
    )
    return run, metrics, comparison


def _actual_rows(artifact_root: Path, anon_id: str) -> list[dict[str, object]]:
    path = artifact_root / "etl" / "v2" / "contracted_quantities.parquet"
    frame = pd.read_parquet(path)
    frame = frame[frame["anon_id"] == anon_id]
    return frame.to_dict("records")


def _metrics(run: PredictRun, actual: list[dict[str, object]], pred_hash: str) -> ExperimentMetrics:
    _ = pred_hash
    predicted = {line.item_code for line in run.result.lines}
    actual_keys = {str(row["catalog_key"]) for row in actual}
    matched = predicted & actual_keys
    qty_errors = 0
    actual_qty = {
        str(row["catalog_key"]): row
        for row in actual
        if str(row.get("quantity.presence")) == "present"
    }
    for line in run.result.lines:
        if line.item_code not in actual_qty or line.quantity is None:
            continue
        other = Decimal(str(actual_qty[line.item_code]["quantity.value"]))
        if line.quantity != other:
            qty_errors += 1
    coverage = "n/a"
    if actual_keys:
        coverage = f"{len(matched)}/{len(actual_keys)}"
    return ExperimentMetrics(
        predicted_items=len(predicted),
        actual_items=len(actual_keys),
        matched=len(matched),
        predicted_only=len(predicted - actual_keys),
        actual_only=len(actual_keys - predicted),
        quantity_abs_errors=qty_errors,
        unresolved=sum(1 for line in run.result.lines if line.review_status == "unresolved"),
        coverage=coverage,
        arithmetic_ok=all(
            line.line_total is None
            or (
                line.quantity is not None
                and line.unit_rate is not None
                and (line.quantity * line.unit_rate).quantize(Decimal("0.01")) == line.line_total
            )
            for line in run.result.lines
        ),
        layout_knowledge_leak=True,
    )
