"""Persist models only under DYAR_ARTIFACT_ROOT. Never git."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

import joblib

from dyar_ai_engine.constants import __version__
from dyar_ai_engine.train.types import SEED


@dataclass
class PersistResult:
    persisted: bool
    dest: str | None
    reason: str
    fingerprint: str
    artifact_hash: str | None = None


def fingerprint(payload: dict[str, object]) -> str:
    encoded = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def persist_run(
    *,
    artifact_root: Path | None,
    selected: dict[str, str],
    config: dict[str, object],
    metrics: dict[str, object],
    models: dict[str, object] | None,
) -> PersistResult:
    fp_payload = {
        "package_version": __version__,
        "seed": SEED,
        "config": config,
        "selected": selected,
    }
    digest = fingerprint(fp_payload)
    if artifact_root is None or not str(artifact_root).strip():
        return PersistResult(
            persisted=False,
            dest=None,
            reason="DYAR_ARTIFACT_ROOT missing; models not written",
            fingerprint=digest,
        )
    directory = Path(artifact_root) / "train" / "v1" / digest[:12]
    directory.mkdir(parents=True, exist_ok=True)
    metrics_path = directory / "oof-metrics-sanitized.json"
    metrics_path.write_text(
        json.dumps(metrics, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8"
    )
    (directory / "fingerprint.json").write_text(
        json.dumps(fp_payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8"
    )
    artifact_hash = None
    if models:
        model_path = directory / "selected.joblib"
        joblib.dump(models, model_path)
        artifact_hash = hashlib.sha256(model_path.read_bytes()).hexdigest()
        (directory / "artifact-hash.txt").write_text(artifact_hash + "\n", encoding="utf-8")
    return PersistResult(
        persisted=True,
        dest=str(directory),
        reason="",
        fingerprint=digest,
        artifact_hash=artifact_hash,
    )
