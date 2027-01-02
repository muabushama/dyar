"""Report frozen eval-2 letters A-F. Missing experiments stay unavailable."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from dyar_ai_engine.evaluation.protocol import PROTOCOL_VERSION, assert_frozen
from dyar_ai_engine.evaluation.strategies import builtin_experiments

BASELINE = {
    "required_f1": 0.5724,
    "quantity_all_target_error": 0.5398,
    "comparable_cost_error": 0.6851,
    "source": "retrieval-corrected default v1sel_median on etl/v3 contracted",
}
BLIND_HISTORICAL_F1 = 0.5641
FINGERPRINT = "c1f39758e570f9b4b8e0f19ffd1fcd97555a00806db45997498309d65c9484d4"


def _metrics(payload: dict[str, Any]) -> dict[str, Any] | None:
    mapped = payload.get("mapped")
    if not isinstance(mapped, dict):
        return None
    required = (mapped.get("required") or {}).get("macro") or {}
    quantity = mapped.get("quantity") or {}
    cost = mapped.get("comparable_cost") or mapped.get("cost") or {}
    return {
        "required_f1": required.get("f1"),
        "quantity_all_target_error": quantity.get("all_target_error"),
        "comparable_cost_error": cost.get("wape_all_targets")
        or (mapped.get("cost") or {}).get("wape_all_targets"),
        "fingerprint": (payload.get("target_fingerprint") or {}).get("all"),
        "source": "prior-eval-2-result",
    }


def report_letters(*, artifact_root: Path, prior_dir: Path | None = None) -> dict[str, Any]:
    protocol_hash = assert_frozen()
    experiments = builtin_experiments()
    prior = Path(prior_dir) if prior_dir else None
    letters = {}
    for code in ("A", "B", "C", "D", "E", "F"):
        experiment = experiments[code]
        available = experiment.factory is not None
        row: dict[str, Any] = {
            "name": experiment.name,
            "available": available,
            "reason": None if available else experiment.unavailable,
            "metrics": None,
            "vs_baseline": None,
        }
        if prior is not None:
            path = prior / code / "result.json"
            if path.is_file():
                payload = json.loads(path.read_text(encoding="utf-8"))
                if payload.get("available") is False:
                    row["available"] = False
                    row["reason"] = payload.get("reason") or row["reason"]
                else:
                    row["metrics"] = _metrics(payload)
                    row["vs_baseline"] = _delta(row["metrics"])
        letters[code] = row
    return {
        "protocol_version": PROTOCOL_VERSION,
        "protocol_hash": protocol_hash,
        "target_fingerprint": FINGERPRINT,
        "baseline": BASELINE,
        "blind_historical_f1": BLIND_HISTORICAL_F1,
        "ninth_project_trained": False,
        "letters": letters,
        "note": (
            "A-C remain the previously measured eval-2 contracted scores when this VM cannot "
            "re-run LOPO. D-F stay unavailable: no grouped DYAR fold predictions from the new "
            "geometry corpora, and no full-building external drawing+BOQ pairs."
        ),
    }


def _delta(metrics: dict[str, Any] | None) -> dict[str, Any] | None:
    if not metrics or metrics.get("required_f1") is None:
        return None
    return {
        "required_f1": round(float(metrics["required_f1"]) - BASELINE["required_f1"], 4),
        "quantity_all_target_error": (
            None
            if metrics.get("quantity_all_target_error") is None
            else round(
                float(metrics["quantity_all_target_error"]) - BASELINE["quantity_all_target_error"],
                4,
            )
        ),
        "comparable_cost_error": (
            None
            if metrics.get("comparable_cost_error") is None
            else round(
                float(metrics["comparable_cost_error"]) - BASELINE["comparable_cost_error"],
                4,
            )
        ),
    }
