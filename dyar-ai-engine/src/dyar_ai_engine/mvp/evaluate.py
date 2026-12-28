"""Project-level out-of-fold evaluation on development projects. Holdout sealed."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.audit.identity import collect_project, list_project_folders
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.mvp.excel_out import write_baseline_vs_v2, write_comparison
from dyar_ai_engine.mvp.predict import PredictRun, run_predict


@dataclass
class ProjectMetrics:
    anon_id: str
    pipeline: str
    predicted_items: int
    required_items: int
    actual_items: int
    matched: int
    predicted_only: int
    actual_only: int
    precision: float
    recall: float
    f1: float
    quantity_abs_errors: int
    quantity_mae: float | None
    quantity_wape: float | None
    unresolved: int
    arithmetic_ok: bool
    layout_knowledge_leak: bool = True


def development_candidates(data_root: Path, drive_folder_id: str, holdout_id: str | None):
    tree = dataset_tree_root(data_root, drive_folder_id)
    records = [
        collect_project(tree, folder, dataset_id="drive-real")
        for folder in list_project_folders(tree)
    ]
    return [
        rec
        for rec in records
        if rec.anon_id != holdout_id
        and FileRole.PDF_2D in rec.roles
        and FileRole.XLSX_CERTIFICATE in rec.roles
    ] or [rec for rec in records if rec.anon_id != holdout_id]


def score_run(run: PredictRun, actual: list[dict[str, object]], *, required_only: bool) -> ProjectMetrics:
    lines = [
        line
        for line in run.result.lines
        if not required_only or line.inclusion == "required" or run.result.pipeline == "baseline"
    ]
    predicted = {line.item_code for line in lines}
    actual_keys = {str(row["catalog_key"]) for row in actual}
    matched = predicted & actual_keys
    precision = (len(matched) / len(predicted)) if predicted else 0.0
    recall = (len(matched) / len(actual_keys)) if actual_keys else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    actual_qty = {
        str(row["catalog_key"]): Decimal(str(row["quantity.value"]))
        for row in actual
        if str(row.get("quantity.presence")) == "present" and row.get("quantity.value") not in (None, "")
    }
    abs_errors = 0
    abs_sum = Decimal("0")
    actual_sum = Decimal("0")
    n_cmp = 0
    for line in lines:
        if line.item_code not in actual_qty or line.quantity is None:
            continue
        other = actual_qty[line.item_code]
        delta = abs(line.quantity - other)
        if delta != 0:
            abs_errors += 1
        abs_sum += delta
        actual_sum += abs(other)
        n_cmp += 1
    mae = float(abs_sum / n_cmp) if n_cmp else None
    wape = float(abs_sum / actual_sum) if actual_sum else None
    return ProjectMetrics(
        anon_id=run.result.target_anon_id or "",
        pipeline=run.result.pipeline,
        predicted_items=len(predicted),
        required_items=sum(1 for line in run.result.lines if line.inclusion == "required"),
        actual_items=len(actual_keys),
        matched=len(matched),
        predicted_only=len(predicted - actual_keys),
        actual_only=len(actual_keys - predicted),
        precision=round(precision, 4),
        recall=round(recall, 4),
        f1=round(f1, 4),
        quantity_abs_errors=abs_errors,
        quantity_mae=mae,
        quantity_wape=wape,
        unresolved=sum(1 for line in lines if line.review_status == "unresolved"),
        arithmetic_ok=all(
            line.line_total is None
            or (
                line.quantity is not None
                and line.unit_rate is not None
                and (line.quantity * line.unit_rate).quantize(Decimal("0.01")) == line.line_total
            )
            for line in run.result.lines
        ),
    )


def actual_rows(artifact_root: Path, anon_id: str) -> list[dict[str, object]]:
    path = artifact_root / "etl" / "v2" / "contracted_quantities.parquet"
    frame = pd.read_parquet(path)
    frame = frame[frame["anon_id"] == anon_id]
    return frame.to_dict("records")


def _inputs(target):
    drawing = next((item.path for item in target.files if item.role is FileRole.PDF_2D), None)
    design = next((item.path for item in target.files if item.role is FileRole.PDF_3D), None)
    info = next((item.path for item in target.files if item.role is FileRole.PROJECT_INFO), None)
    return drawing, design, info


def run_lopo(
    *,
    data_root: Path,
    artifact_root: Path,
    drive_folder_id: str,
) -> dict[str, object]:
    lock = load_holdout_lock(artifact_root)
    holdout_id = str(lock["anon_id"]) if lock else None
    candidates = development_candidates(data_root, drive_folder_id, holdout_id)
    if not candidates:
        raise RuntimeError("no development project available")
    rows: list[dict[str, object]] = []
    worst_v2: ProjectMetrics | None = None
    first_v2: PredictRun | None = None
    first_base: PredictRun | None = None
    first_actual: list[dict[str, object]] | None = None
    for target in sorted(candidates, key=lambda rec: rec.anon_id):
        drawing, design, info = _inputs(target)
        if drawing is None and design is None and info is None:
            continue
        base = run_predict(
            artifact_root=artifact_root,
            drawing=drawing,
            design=design,
            info=info,
            exclude_anon_id=target.anon_id,
            holdout_anon_id=holdout_id,
            pipeline="baseline",
            run_id=f"lopo-base-{target.anon_id[:8]}",
        )
        v2 = run_predict(
            artifact_root=artifact_root,
            drawing=drawing,
            design=design,
            info=info,
            exclude_anon_id=target.anon_id,
            holdout_anon_id=holdout_id,
            pipeline="v2",
            run_id=f"lopo-v2-{target.anon_id[:8]}",
        )
        actual = actual_rows(artifact_root, target.anon_id)
        write_comparison(v2.result, actual, v2.directory)
        m_base = score_run(base, actual, required_only=False)
        m_v2 = score_run(v2, actual, required_only=True)
        rows.append({"baseline": asdict(m_base), "v2": asdict(m_v2)})
        if worst_v2 is None or m_v2.f1 < worst_v2.f1:
            worst_v2 = m_v2
        if first_v2 is None:
            first_v2, first_base, first_actual = v2, base, actual
    if first_v2 is None or first_base is None or first_actual is None:
        raise RuntimeError("no evaluable development project")
    comparison_dir = artifact_root / "mvp" / "phase7a"
    comparison_dir.mkdir(parents=True, exist_ok=True)
    write_baseline_vs_v2(first_base.result, first_v2.result, first_actual, comparison_dir)
    write_comparison(first_v2.result, first_actual, comparison_dir)
    write_prediction_copies(first_v2, comparison_dir)
    payload = {
        "holdout_anon_id": holdout_id,
        "n_projects": len(rows),
        "projects": rows,
        "worst_v2": asdict(worst_v2) if worst_v2 else None,
        "macro": _macro(rows),
        "layout_knowledge_leak": True,
        "layout_knowledge_note": (
            "Parsers and taxonomy were developed on all eight development projects. "
            "Each fold excludes the target certificate from retrieval. "
            "This is not independent final-holdout evidence."
        ),
        "arithmetic_ok": all(row["v2"]["arithmetic_ok"] and row["baseline"]["arithmetic_ok"] for row in rows),
    }
    (comparison_dir / "lopo.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n",
        encoding="utf-8",
    )
    return payload


def write_prediction_copies(run: PredictRun, directory: Path) -> None:
    from dyar_ai_engine.mvp.excel_out import write_prediction_workbooks

    write_prediction_workbooks(run.result, directory)


def _macro(rows: list[dict[str, object]]) -> dict[str, object]:
    def avg(pipeline: str, field: str) -> float:
        values = [float(row[pipeline][field]) for row in rows]  # type: ignore[index]
        return round(sum(values) / len(values), 4) if values else 0.0

    return {
        "baseline": {k: avg("baseline", k) for k in ("precision", "recall", "f1", "predicted_only", "actual_only")},
        "v2": {k: avg("v2", k) for k in ("precision", "recall", "f1", "predicted_only", "actual_only")},
    }
