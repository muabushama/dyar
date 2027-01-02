"""CLI commands for the standalone estimator."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.estimator.service import EstimateRequest, estimate
from dyar_ai_engine.estimator.types import EstimatorError


def artifact_root() -> Path:
    settings = load_settings()
    return Path(settings.artifact_root) if settings.artifact_root else Path("artifacts")


def cmd_estimate(
    *,
    infos: list[Path],
    drawings: list[Path],
    designs: list[Path],
    specs: list[Path],
    price_book: Path | None,
    project_name: str,
    exclude_project: str | None,
    visual: bool,
    strategy_config: Path | None,
) -> int:
    try:
        result = estimate(
            EstimateRequest.from_paths(
                artifact_root(),
                project_name=project_name,
                infos=infos,
                drawings=drawings,
                designs=designs,
                specs=specs,
                price_book=price_book,
                exclude_project=exclude_project,
                visual=visual,
                strategy_config=strategy_config,
            )
        )
    except EstimatorError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    payload = {
        "run_id": result.run_id,
        "project_name": result.project_name,
        "strategy": result.strategy.name,
        "data_version": result.strategy.data_version,
        "line_count": len(result.lines),
        "project_total": None
        if result.totals.project_total is None
        else format(result.totals.project_total, "f"),
        "complete": result.totals.complete,
        "banner": result.banner,
        "files": {
            "boq": "DYAR_BOQ.xlsx",
            "certificate": "DYAR_Forecast_Certificate.xlsx",
            "audit": "DYAR_Calculation_Audit.xlsx",
        },
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def cmd_app(*, port: int) -> int:
    os.environ["STREAMLIT_SERVER_ADDRESS"] = "127.0.0.1"
    os.environ["STREAMLIT_BROWSER_GATHER_USAGE_STATS"] = "false"
    app = Path(__file__).resolve().parents[1] / "ui" / "app.py"
    command = [
        sys.executable,
        "-m",
        "streamlit",
        "run",
        str(app),
        "--server.address",
        "127.0.0.1",
        "--server.port",
        str(port),
        "--browser.gatherUsageStats",
        "false",
    ]
    return subprocess.call(command)


def cmd_vision_prepare(*, design: Path) -> int:
    from dyar_ai_engine.mvp.render_pages import load_render_deck
    from dyar_ai_engine.mvp.vision_compare import semantic_evidence

    if not design.is_file():
        print("ملف التصميم غير موجود.", file=sys.stderr)
        return 2
    try:
        deck = load_render_deck(design)
        evidence = semantic_evidence(deck, artifact_root(), run_missing=True)
    except Exception:
        print("تعذر تجهيز الأدلة البصرية على هذا الجهاز.", file=sys.stderr)
        return 2
    print(
        json.dumps(
            {
                "renders": len(deck.renders),
                "views": evidence.views,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


def cmd_vision_analyze(*, run_id: str) -> int:
    from dyar_ai_engine.estimator.service import open_run, refresh_workbooks
    from dyar_ai_engine.estimator.storage import run_directory
    from dyar_ai_engine.estimator.types import EstimatorError
    from dyar_ai_engine.estimator.vision_job import analyse_designs, design_files

    root = artifact_root()
    try:
        estimate_now = open_run(root, run_id)
        directory = run_directory(root, run_id)
        state = analyse_designs(
            artifact_root=root,
            directory=directory,
            designs=design_files(directory, estimate_now),
        )
        if state.status == "complete":
            refresh_workbooks(root, run_id)
    except EstimatorError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps(state.model_dump(mode="json"), ensure_ascii=False, indent=2))
    return 0 if state.status in {"complete", "cancelled"} else 2


def cmd_measurements_apply(*, run_id: str, path: Path) -> int:
    from dyar_ai_engine.estimator.measurements import ProjectMeasurements, save_measurements
    from dyar_ai_engine.estimator.service import refresh_workbooks
    from dyar_ai_engine.estimator.storage import run_directory
    from dyar_ai_engine.estimator.types import EstimatorError

    root = artifact_root()
    try:
        payload = ProjectMeasurements.model_validate_json(path.read_text(encoding="utf-8"))
        save_measurements(run_directory(root, run_id), payload)
        refresh_workbooks(root, run_id)
    except EstimatorError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps({"run_id": run_id, "rooms": len(payload.rooms)}, ensure_ascii=False))
    return 0


def cmd_dataset_add(
    *,
    name: str,
    infos: list[Path],
    drawings: list[Path],
    designs: list[Path],
    specs: list[Path],
    boqs: list[Path],
    executed: list[Path],
    certificates: list[Path],
    prices: list[Path],
) -> int:
    from dyar_ai_engine.estimator.dataset import add_project
    from dyar_ai_engine.estimator.intake import Upload
    from dyar_ai_engine.estimator.types import EstimatorError

    def _up(paths: list[Path]) -> list[Upload]:
        return [Upload.from_path(path) for path in paths]

    try:
        record = add_project(
            artifact_root(),
            project_name=name,
            uploads={
                "info": _up(infos),
                "drawing": _up(drawings),
                "design": _up(designs),
                "spec": _up(specs),
                "boq": _up(boqs),
                "executed": _up(executed),
                "certificate": _up(certificates),
                "prices": _up(prices),
            },
        )
    except EstimatorError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(record.model_dump_json(indent=2))
    return 0


def cmd_dataset_approve(*, project_id: str, reason: str) -> int:
    from dyar_ai_engine.estimator.dataset import approve_labels
    from dyar_ai_engine.estimator.types import EstimatorError

    try:
        record = approve_labels(artifact_root(), project_id, reason=reason, approve=True)
    except EstimatorError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(record.model_dump_json(indent=2))
    return 0


def cmd_canonical_export(*, run_id: str | None) -> int:
    from dyar_ai_engine.estimator.exports import export_canonical_review
    from dyar_ai_engine.estimator.storage import run_directory
    from dyar_ai_engine.estimator.types import EstimatorError

    root = artifact_root()
    try:
        directory = run_directory(root, run_id) if run_id else None
        path = export_canonical_review(root, directory)
    except EstimatorError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps({"workbook": str(path.name), "auto_approved": 0}, ensure_ascii=False))
    return 0


def cmd_canonical_import(*, workbook: Path) -> int:
    from dyar_ai_engine.estimator.exports import import_canonical_review
    from dyar_ai_engine.estimator.types import EstimatorError

    try:
        result = import_canonical_review(artifact_root(), workbook)
    except (EstimatorError, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    return 0
