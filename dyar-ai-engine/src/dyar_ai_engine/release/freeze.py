"""Build a freeze manifest for one release candidate. Does not open holdout targets."""

from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path
from typing import Any

from dyar_ai_engine.constants import __version__
from dyar_ai_engine.estimator.strategy import DEFAULT_DATA_VERSION, DEFAULT_PIPELINE
from dyar_ai_engine.evaluation.protocol import PROTOCOL_VERSION, protocol_hash

PINNED = (
    "etl/v3/contracted_quantities.parquet",
    "etl/v3/price_history.parquet",
    "etl/v3/boq_catalog.parquet",
    "external/extra_synonyms.json",
    "external/qty_factors.json",
    "finance/billed_rates.parquet",
)


def build_freeze(
    artifact_root: Path,
    *,
    commit: str | None = None,
    extra: dict[str, str] | None = None,
) -> dict[str, Any]:
    root = Path(artifact_root)
    artifacts = {name: _sha256(root / name) for name in PINNED if (root / name).is_file()}
    if extra:
        for name, digest in extra.items():
            artifacts[name] = digest
    metrics = json.loads(
        (Path(__file__).with_name("eval2_metrics.json")).read_text(encoding="utf-8")
    )
    return {
        "release": "rc1",
        "engine_version": __version__,
        "commit": commit or _commit(),
        "etl_version": DEFAULT_DATA_VERSION,
        "selected_default": DEFAULT_PIPELINE,
        "target_rule": "contracted",
        "protocol": PROTOCOL_VERSION,
        "metric_definitions": protocol_hash(),
        "target_fingerprint": metrics["target_fingerprint"],
        "pricing_assumption": "historical_reference_undated_not_current_market",
        "prediction_thresholds": {
            "item_promotion_gain": 0.02,
            "holm": 0.05,
            "matcher_auto_approve": False,
        },
        "acceptance": {
            "status": metrics["status"],
            "required_f1": metrics["f1"],
            "quantity_error": metrics["quantity_error"],
            "cost_error": metrics["cost_error"],
        },
        "artifacts": artifacts,
        "holdout_opened": False,
        "catboost": "gated",
    }


def write_freeze(artifact_root: Path, destination: Path, *, commit: str | None = None) -> Path:
    payload = build_freeze(artifact_root, commit=commit)
    destination.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    destination.write_text(text, encoding="utf-8")
    destination.chmod(0o600)
    return destination


def _commit() -> str:
    return subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()


def _sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()
