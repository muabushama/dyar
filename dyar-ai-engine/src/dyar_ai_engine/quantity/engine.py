"""Run versioned QS rules. Recalculate after approved corrections."""

from __future__ import annotations

import json
from dataclasses import dataclass
from importlib import resources
from pathlib import Path

from dyar_ai_engine.quantity.corrections import ApprovedCorrection, apply_corrections
from dyar_ai_engine.quantity.evaluate import GoldenQuantities, evaluate
from dyar_ai_engine.quantity.policy import POLICY_ID, pending_approval_ids
from dyar_ai_engine.quantity.rules import compute_lines
from dyar_ai_engine.quantity.types import QuantityResult, TakeoffModel

GOLDEN_PACKAGE = "dyar_ai_engine.quantity.goldens"


@dataclass
class QuantityRun:
    result: QuantityResult
    model: TakeoffModel


def load_takeoff(path: Path) -> TakeoffModel:
    return TakeoffModel.model_validate(json.loads(path.read_text(encoding="utf-8")))


def load_packaged_takeoff(name: str) -> TakeoffModel:
    raw = resources.files(GOLDEN_PACKAGE).joinpath(name).read_text(encoding="utf-8")
    model = TakeoffModel.model_validate(json.loads(raw))
    if model.marker != "SYNTHETIC":
        raise ValueError("packaged takeoffs must be labelled SYNTHETIC")
    return model


def run_takeoff(model: TakeoffModel, golden: GoldenQuantities | None = None) -> QuantityResult:
    lines = compute_lines(model)
    incomplete = [
        line.line_id
        for line in lines
        if line.installed is None and line.basis == "unknown_needs_review"
    ]
    result = QuantityResult(
        takeoff_id=model.takeoff_id,
        policy_id=model.policy.policy_id or POLICY_ID,
        marker=model.marker,
        review_status=model.review_status,
        geometry_verified=model.geometry_verified,
        lines=lines,
        incomplete_ids=incomplete,
        pending_approvals=pending_approval_ids(),
        synthetic=model.marker == "SYNTHETIC",
    )
    if golden is not None:
        result.mismatches = evaluate(result, golden)
    result.verified = _verified(result, model)
    return result


def run_synthetic_takeoff() -> QuantityRun:
    model = load_packaged_takeoff("complete.json")
    golden = _load_golden()
    return QuantityRun(result=run_takeoff(model, golden), model=model)


def recalculate(model: TakeoffModel, correction: ApprovedCorrection) -> QuantityResult:
    patched = apply_corrections(model, correction)
    return run_takeoff(patched)


def write_result(result: QuantityResult, artifact_root: Path) -> Path:
    directory = artifact_root / "quantity" / "v1"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{result.takeoff_id}.json"
    path.write_text(result.model_dump_json(indent=2), encoding="utf-8")
    return path


def _load_golden() -> GoldenQuantities:
    raw = resources.files(GOLDEN_PACKAGE).joinpath("engineer_reviewed.json")
    return GoldenQuantities.model_validate(json.loads(raw.read_text(encoding="utf-8")))


def _verified(result: QuantityResult, model: TakeoffModel) -> bool:
    if not model.geometry_verified:
        return False
    if model.review_status == "unreviewed":
        return False
    if result.mismatches:
        return False
    required = [
        line
        for line in result.lines
        if line.family != "hidden_service" and line.scope != "excluded"
    ]
    if any(line.installed is None for line in required):
        return False
    if model.review_status == "engine_synthetic":
        return model.marker == "SYNTHETIC"
    if model.review_status == "engineer_reviewed":
        return bool(model.reviewer)
    return False
