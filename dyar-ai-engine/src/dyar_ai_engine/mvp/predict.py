"""End-to-end prediction. Certificate files are not prediction inputs."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

from dyar_ai_engine.mvp.estimate import estimate_line
from dyar_ai_engine.mvp.excel_out import write_prediction_workbooks
from dyar_ai_engine.mvp.infer import extract_inference
from dyar_ai_engine.mvp.retrieve import load_historical_index, select_items
from dyar_ai_engine.mvp.types import PredictionResult


@dataclass
class PredictRun:
    result: PredictionResult
    directory: Path
    files: dict[str, str]


def run_predict(
    *,
    artifact_root: Path,
    drawing: Path | None,
    design: Path | None,
    info: Path | None = None,
    price_book: Path | None = None,
    exclude_anon_id: str | None = None,
    holdout_anon_id: str | None = None,
    run_id: str | None = None,
) -> PredictRun:
    if drawing is None and design is None and info is None:
        raise ValueError("at least one inference input is required")
    ctx = extract_inference(info=info, drawing=drawing, design=design)
    items = load_historical_index(
        artifact_root,
        exclude_anon_id=exclude_anon_id,
        holdout_anon_id=holdout_anon_id,
    )
    chosen = select_items(items)
    lines = [estimate_line(item, ctx) for item in chosen]
    if ctx.design_families:
        families = set(ctx.design_families)
        for line in lines:
            if line.category in families:
                line.evidence.append("design_candidate_family")
    category_totals: dict[str, Decimal | None] = {}
    incomplete_cat: set[str] = set()
    for line in lines:
        bucket = category_totals.get(line.category)
        if not line.total_complete or line.line_total is None:
            incomplete_cat.add(line.category)
            continue
        category_totals[line.category] = (bucket or Decimal("0")) + line.line_total
    for name in incomplete_cat:
        category_totals[name] = None
    complete_lines = [line for line in lines if line.total_complete and line.line_total is not None]
    project_total = None
    project_complete = bool(complete_lines) and len(complete_lines) == len(lines)
    if complete_lines:
        project_total = sum(
            (line.line_total or Decimal("0") for line in complete_lines),
            Decimal("0"),
        )
        if not project_complete:
            # Partial total is reported but flagged incomplete.
            pass
    stamp = run_id or datetime.now(UTC).strftime("mvp-%Y%m%dT%H%M%SZ")
    result = PredictionResult(
        run_id=stamp,
        target_anon_id=exclude_anon_id,
        lines=lines,
        category_totals=category_totals,
        project_total=project_total,
        project_total_complete=project_complete,
        missing_information=sorted(set(ctx.missing)),
        price_assumption=(
            "approved_price_book"
            if price_book is not None
            else "historical_reference_undated_not_current_market"
        ),
        models_trained=[],
        baselines_used=["historical_median", "historical_retrieval"],
        sources_checked=ctx.sources_checked,
        training=False,
    )
    if ctx.indoor_area_m2 is not None:
        result.baselines_used.append("qty_per_area")
    directory = artifact_root / "mvp" / stamp
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "prediction.json").write_text(
        result.model_dump_json(indent=2) + "\n", encoding="utf-8"
    )
    files = write_prediction_workbooks(result, directory)
    digest = hashlib.sha256(result.model_dump_json().encode("utf-8")).hexdigest()
    meta = {
        "run_id": stamp,
        "prediction_sha256": digest,
        "exclude_anon_id": exclude_anon_id,
        "holdout_anon_id": holdout_anon_id,
        "training": False,
        "files": files,
    }
    (directory / "run-meta.json").write_text(
        json.dumps(meta, indent=2) + "\n", encoding="utf-8"
    )
    return PredictRun(result=result, directory=directory, files=files)
