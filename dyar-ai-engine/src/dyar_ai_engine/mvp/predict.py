"""End-to-end prediction. Certificate files are not prediction inputs."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import TYPE_CHECKING

from dyar_ai_engine.etl.versions import etl_root, resolve_etl_version
from dyar_ai_engine.mvp.estimate import estimate_line
from dyar_ai_engine.mvp.excel_out import write_prediction_workbooks
from dyar_ai_engine.mvp.infer import InferenceContext, extract_inference
from dyar_ai_engine.mvp.retrieve import load_index
from dyar_ai_engine.mvp.select import (
    nearest_projects,
    select_items_v1,
    select_items_v2,
    select_items_v3,
    select_items_visual,
)
from dyar_ai_engine.mvp.types import PredictionResult
from dyar_ai_engine.mvp.vision_semantic import (
    OPENCV_PROVIDER,
    SEMANTIC_PROVIDER,
    VisionEvidence,
)

if TYPE_CHECKING:
    from dyar_ai_engine.canonical.mapping import IdentityMap

CANONICAL_PIPELINE = "v1sel_v2qty_canonical"
CANONICAL_PIPELINES = {CANONICAL_PIPELINE, "v1sel_median_canonical"}
VISUAL_PIPELINES = {
    "v1sel_v2qty_opencv": OPENCV_PROVIDER,
    "v1sel_v2qty_semantic": SEMANTIC_PROVIDER,
    "v1sel_v2qty_semantic_retrieval": SEMANTIC_PROVIDER,
}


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
    pipeline: str = "v2",
    emit_excel: bool = True,
    vision: VisionEvidence | None = None,
    identity: IdentityMap | None = None,
    etl_version: str | None = None,
    context: InferenceContext | None = None,
    directory: Path | None = None,
) -> PredictRun:
    if context is None and drawing is None and design is None and info is None:
        raise ValueError("at least one inference input is required")
    expected_provider = VISUAL_PIPELINES.get(pipeline)
    if expected_provider and (vision is None or vision.provider != expected_provider):
        raise ValueError(f"{pipeline} needs {expected_provider} evidence")
    if identity is not None and pipeline not in CANONICAL_PIPELINES:
        raise ValueError(f"an identity map only applies to {sorted(CANONICAL_PIPELINES)}")
    if pipeline in CANONICAL_PIPELINES and identity is None:
        from dyar_ai_engine.canonical.apply import load_saved_map

        identity = load_saved_map(artifact_root)
    from dyar_ai_engine.etl.taxonomy import load_extra_synonyms

    load_extra_synonyms(artifact_root / "external" / "extra_synonyms.json")
    ctx = context or extract_inference(
        info=info,
        drawing=drawing,
        design=design,
        engineering=("eng" in pipeline or pipeline.endswith("_ext")),
    )
    index = load_index(
        artifact_root,
        exclude_anon_id=exclude_anon_id,
        holdout_anon_id=holdout_anon_id,
        identity=identity,
        etl_version=etl_version,
    )
    select_mode, qty_mode = _strategy(pipeline)
    if qty_mode == "ext" and not ctx.external_factors:
        from dyar_ai_engine.mvp.external_qty import load_qty_factors

        ctx.external_factors = load_qty_factors(artifact_root)
    if "billed" in pipeline:
        import pandas as pd

        from dyar_ai_engine.mvp.billed_rates import apply_billed_rates, load_billed_medians

        catalog = pd.read_parquet(etl_root(artifact_root, etl_version) / "boq_catalog.parquet")
        index = apply_billed_rates(index, load_billed_medians(artifact_root, catalog))
    retrieval_families = ctx.family_set()
    if pipeline == "v1sel_v2qty_semantic_retrieval" and vision is not None:
        retrieval_families |= vision.families()
    neighbors = nearest_projects(index, retrieval_families, k=3)
    models_trained: list[str] = []
    baselines = ["historical_median", "historical_retrieval"]
    if select_mode == "v1":
        selected = select_items_v1(index)
    elif select_mode == "visual" and vision is not None:
        selected = select_items_visual(index, ctx, vision)
        baselines.append("visual_evidence_selection")
    elif select_mode == "v3":
        selected = select_items_v3(index, ctx)
        baselines.append("v3_hybrid_selection")
    else:
        selected = select_items_v2(index, ctx)
        baselines.append("scope_aware_selection")
    use_neighbors = neighbors if qty_mode == "v2" else []
    if qty_mode == "v2":
        baselines.extend(["similar_project", "knn"])
    lines = [
        estimate_line(
            row.item,
            ctx,
            neighbor_ids=use_neighbors,
            inclusion=row.inclusion,
            reason=row.reason,
            qty_mode=qty_mode,
        )
        for row in selected
    ]
    if price_book is not None:
        from dyar_ai_engine.estimator.pricebook import price_predicted_lines

        lines = price_predicted_lines(lines, price_book)
    if any(line.quantity_method == "trained_model" for line in lines):
        models_trained.append("ridge_intercept")
    if ctx.design_families:
        families = set(ctx.design_families)
        for line in lines:
            if line.category in families:
                line.evidence.append("design_candidate_family")
    category_totals: dict[str, Decimal | None] = {}
    incomplete_cat: set[str] = set()
    scored = [
        line for line in lines if pipeline in {"baseline", "v1"} or line.inclusion == "required"
    ]
    for line in scored:
        bucket = category_totals.get(line.category)
        if not line.total_complete or line.line_total is None:
            incomplete_cat.add(line.category)
            continue
        category_totals[line.category] = (bucket or Decimal("0")) + line.line_total
    for name in incomplete_cat:
        category_totals[name] = None
    complete_lines = [
        line for line in scored if line.total_complete and line.line_total is not None
    ]
    project_total = None
    project_complete = bool(complete_lines) and len(complete_lines) == len(scored)
    if complete_lines:
        project_total = sum(
            (line.line_total or Decimal("0") for line in complete_lines),
            Decimal("0"),
        )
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
            if any(line.unit_rate_source == "approved_price_book" for line in lines)
            else "historical_reference_undated_not_current_market"
        ),
        models_trained=models_trained,
        baselines_used=baselines,
        sources_checked=ctx.sources_checked,
        training=False,
        pipeline=pipeline,
        visual_evidence=vision if expected_provider else None,
    )
    if ctx.indoor_area_m2 is not None:
        result.baselines_used.append("qty_per_area")
    directory = directory or artifact_root / "mvp" / stamp
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "prediction.json").write_text(
        result.model_dump_json(indent=2) + "\n", encoding="utf-8"
    )
    files = write_prediction_workbooks(result, directory) if emit_excel else {}
    digest = hashlib.sha256(result.model_dump_json().encode("utf-8")).hexdigest()
    meta = {
        "run_id": stamp,
        "prediction_sha256": digest,
        "exclude_anon_id": exclude_anon_id,
        "holdout_anon_id": holdout_anon_id,
        "training": False,
        "pipeline": pipeline,
        "etl_version": resolve_etl_version(etl_version),
        "files": files,
        "inferred_families": sorted(ctx.family_set()),
        "room_types": ctx.room_types,
        "neighbors": neighbors,
    }
    (directory / "run-meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return PredictRun(result=result, directory=directory, files=files)


def _strategy(pipeline: str) -> tuple[str, str]:
    mapping = {
        "baseline": ("v1", "v1"),
        "v1": ("v1", "v1"),
        "v1sel_v2qty": ("v1", "v2"),
        "v1sel_median": ("v1", "median"),
        "v1sel_median_eng": ("v1", "eng"),
        "v1sel_median_eng_ext": ("v1", "ext"),
        "v1sel_median_billed": ("v1", "median"),
        "v1sel_median_canonical": ("v1", "median"),
        CANONICAL_PIPELINE: ("v1", "v2"),
        "v2": ("v2", "v2"),
        "v3": ("v3", "v2"),
        **{name: ("visual", "v2") for name in VISUAL_PIPELINES},
    }
    return mapping.get(pipeline, ("v2", "v2"))
