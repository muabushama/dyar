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
