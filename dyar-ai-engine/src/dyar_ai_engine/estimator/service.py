"""One estimation entry point. The target certificate is never an input."""

from __future__ import annotations

import traceback
from dataclasses import dataclass, field
from pathlib import Path

from dyar_ai_engine.estimator.calc import recalculate, round_money, round_quantity
from dyar_ai_engine.estimator.corrections import apply_history
from dyar_ai_engine.estimator.documents import read_documents, saved_visual_evidence
from dyar_ai_engine.estimator.intake import Role, Upload, stage_uploads
from dyar_ai_engine.estimator.known_projects import holdout_id, resolve_exclusion
from dyar_ai_engine.estimator.measurements import overlay_measurements
from dyar_ai_engine.estimator.pricebook import apply_price_book, load_price_book
from dyar_ai_engine.estimator.storage import (
    create_run,
    now_utc,
    private_directory,
    run_directory,
    write_private,
)
from dyar_ai_engine.estimator.strategy import StrategyInputs, historical_ranges, load_strategy
from dyar_ai_engine.estimator.types import Estimate, EstimateLine, EstimatorError
from dyar_ai_engine.estimator.vision_job import overlay_visual_evidence
from dyar_ai_engine.estimator.workbooks import write_estimate_workbooks
from dyar_ai_engine.mvp.types import PredictedLine


@dataclass
class EstimateRequest:
    artifact_root: Path
    project_name: str = "مشروع جديد"
    infos: list[Upload] = field(default_factory=list)
    drawings: list[Upload] = field(default_factory=list)
    designs: list[Upload] = field(default_factory=list)
    specs: list[Upload] = field(default_factory=list)
    price_books: list[Upload] = field(default_factory=list)
    exclude_project: str | None = None
    visual: bool = False
    strategy_config: Path | None = None
    synthetic: bool = False

    @classmethod
    def from_paths(
        cls,
        artifact_root: Path,
        *,
        project_name: str = "مشروع جديد",
        infos: list[Path] | None = None,
        drawings: list[Path] | None = None,
        designs: list[Path] | None = None,
        specs: list[Path] | None = None,
        price_book: Path | None = None,
        exclude_project: str | None = None,
        visual: bool = False,
        strategy_config: Path | None = None,
        synthetic: bool = False,
    ) -> EstimateRequest:
        books = [Upload.from_path(price_book)] if price_book else []
        return cls(
            artifact_root=artifact_root,
            project_name=project_name,
            infos=[Upload.from_path(path) for path in infos or []],
            drawings=[Upload.from_path(path) for path in drawings or []],
            designs=[Upload.from_path(path) for path in designs or []],
            specs=[Upload.from_path(path) for path in specs or []],
            price_books=books,
            exclude_project=exclude_project,
            visual=visual,
            strategy_config=strategy_config,
            synthetic=synthetic,
        )


def estimate(request: EstimateRequest) -> Estimate:
    if not (request.infos or request.drawings or request.designs or request.specs):
        raise EstimatorError("يلزم ملف بيانات مشروع أو مخطط أو تصميم أو مواصفات.")
    run_id, directory = create_run(request.artifact_root)
    try:
        return _estimate(request, run_id, directory)
    except EstimatorError:
        raise
    except Exception as exc:
        _log(directory, exc)
        raise EstimatorError("تعذر إكمال التقدير. التفاصيل في السجل الخاص لهذا التشغيل.") from exc


def open_run(artifact_root: Path, run_id: str) -> Estimate:
    directory = run_directory(artifact_root, run_id)
    path = directory / "estimate.json"
    if not path.is_file():
        raise EstimatorError("هذا التقدير غير مكتمل أو غير موجود.")
    base = Estimate.model_validate_json(path.read_text(encoding="utf-8"))
    with_visual = overlay_visual_evidence(base, directory)
    with_measured = overlay_measurements(with_visual, directory)
    return apply_history(with_measured, directory)


def refresh_workbooks(artifact_root: Path, run_id: str) -> dict[str, Path]:
    estimate_now = open_run(artifact_root, run_id)
    directory = run_directory(artifact_root, run_id)
    return write_estimate_workbooks(estimate_now, directory)


def _estimate(request: EstimateRequest, run_id: str, directory: Path) -> Estimate:
    inputs = private_directory(directory / "inputs")
    groups: dict[Role, list[Upload]] = {
        "info": request.infos,
        "drawing": request.drawings,
        "design": request.designs,
        "spec": request.specs,
        "price_book": request.price_books,
    }
    staged = stage_uploads(groups, inputs)
    excluded = resolve_exclusion(request.artifact_root, staged, request.exclude_project)
    context, analysis, staged = read_documents(staged)
    visual, evidence = saved_visual_evidence(staged, request.artifact_root)
    analysis.visual = visual
    strategy = load_strategy(
        request.artifact_root, request.strategy_config, visual=request.visual
    )
    if request.visual and evidence is None:
        raise EstimatorError(
            "لا توجد أدلة بصرية محفوظة وكاملة لهذا التصميم. "
            "شغّل أمر تجهيز الرؤية على هذا الجهاز أولاً، ثم أعد التقدير."
        )
    work = private_directory(directory / "work")
    result = strategy.provider(
        StrategyInputs(
            artifact_root=request.artifact_root,
            work_directory=work,
            run_id=run_id,
            context=context,
            drawings=[item.path for item in staged if item.document.role == "drawing"],
            designs=[item.path for item in staged if item.document.role == "design"],
            infos=[item.path for item in staged if item.document.role == "info"],
            specs=[item.path for item in staged if item.document.role == "spec"],
            excluded_project=excluded,
            holdout_project=holdout_id(request.artifact_root),
            vision=evidence if request.visual else None,
            data_version=strategy.data_version,
            artifacts=strategy.artifacts,
        )
    )
    quantities, rates = historical_ranges(
        request.artifact_root,
        excluded_project=excluded,
        holdout_project=holdout_id(request.artifact_root),
        data_version=strategy.data_version,
    )
    lines = [
        _line(index, predicted, quantities, rates)
        for index, predicted in enumerate(result.lines, start=1)
    ]
    book_counts: dict[str, int] = {}
    books = [item for item in staged if item.document.role == "price_book"]
    if books:
        priced, book_counts = apply_price_book(lines, load_price_book(books[0].path))
        lines = priced
    lines, totals = recalculate(lines)
    warnings = list(analysis.warnings)
    if excluded:
        warnings.append("استُبعد مشروع مطابق من السجل التاريخي حتى لا يُقدَّر من نفسه.")
    if any(status.renders and not status.complete for status in visual):
        warnings.append(
            "بعض صفحات التصميم لم تُحلَّل بصرياً بعد. التطبيق لا يبدأ هذا التحليل من تلقاء نفسه."
        )
    estimate_now = Estimate(
        run_id=run_id,
        created_at=now_utc(),
        project_name=request.project_name.strip() or "مشروع جديد",
        synthetic=request.synthetic,
        strategy=strategy.record(request.artifact_root, result),
        documents=[item.document for item in staged],
        analysis=analysis,
        excluded_project=excluded,
        lines=lines,
        totals=totals,
        price_book=book_counts,
        warnings=warnings,
    )
    write_private(
        directory / "estimate.json",
        (estimate_now.model_dump_json(indent=2) + "\n").encode("utf-8"),
    )
    write_estimate_workbooks(estimate_now, directory)
    _restrict(directory)
    return estimate_now


def _line(index: int, predicted: PredictedLine, quantities, rates) -> EstimateLine:
    quantity = round_quantity(predicted.quantity)
    rate = round_money(predicted.unit_rate)
    return EstimateLine(
        line_id=f"L{index:03d}",
        item_code=predicted.item_code,
        description=predicted.description_ar,
        category=predicted.category,
        unit=predicted.unit,
        quantity=quantity,
        quantity_method=predicted.quantity_method,
        material_cost=round_money(predicted.material_cost),
        labor_cost=round_money(predicted.labor_cost),
        unit_rate=rate,
        rate_source=predicted.unit_rate_source,
        inclusion=predicted.inclusion,
        evidence=list(predicted.evidence),
        quantity_range=quantities.get(predicted.item_code),
        rate_range=rates.get(predicted.item_code),
        raw_quantity=predicted.quantity,
        raw_unit_rate=predicted.unit_rate,
    )


def _restrict(directory: Path) -> None:
    for path in directory.rglob("*"):
        if path.is_symlink():
            continue
        path.chmod(0o700 if path.is_dir() else 0o600)
    directory.chmod(0o700)


def _log(directory: Path, exc: Exception) -> None:
    write_private(
        directory / "error.log",
        "".join(traceback.format_exception(exc)).encode("utf-8"),
    )
    (directory / "error.log").chmod(0o600)
