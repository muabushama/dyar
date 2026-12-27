"""Deterministic project-level split. Holdout chosen without target values."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from dyar_ai_engine.audit.identity import ProjectRecord
from dyar_ai_engine.audit.roles import COMPLETE_ROLES

HOLDOUT_SALT = "dyar-ai-engine-holdout-v1"
LOCK_NAME = "holdout-lock.json"


def holdout_score(anon_id: str) -> str:
    digest = hashlib.sha256()
    digest.update(anon_id.encode("utf-8"))
    digest.update(b"|")
    digest.update(HOLDOUT_SALT.encode("utf-8"))
    return digest.hexdigest()


def choose_holdout(records: list[ProjectRecord]) -> ProjectRecord | None:
    eligible = [record for record in records if record.complete and record.duplicate_of is None]
    if not eligible:
        return None
    chosen = max(eligible, key=lambda record: holdout_score(record.anon_id))
    for record in records:
        record.holdout = record.anon_id == chosen.anon_id
    return chosen


@dataclass
class HoldoutLock:
    anon_id: str
    locked_at: str
    basis: str
    eligibility_roles: list[str]
    target_values_used: bool
    development_anon_ids: list[str]


def write_holdout_lock(
    artifact_root: Path,
    records: list[ProjectRecord],
    chosen: ProjectRecord,
) -> Path:
    development = sorted(
        record.anon_id for record in records if not record.holdout and record.duplicate_of is None
    )
    payload = HoldoutLock(
        anon_id=chosen.anon_id,
        locked_at=datetime.now(tz=UTC).isoformat(),
        basis="complete_eligible_max_sha256_anon_id",
        eligibility_roles=sorted(str(role) for role in COMPLETE_ROLES),
        target_values_used=False,
        development_anon_ids=development,
    )
    directory = artifact_root / "audit"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / LOCK_NAME
    path.write_text(json.dumps(payload.__dict__, indent=2) + "\n", encoding="utf-8")
    return path


def load_holdout_lock(artifact_root: Path) -> dict[str, object] | None:
    path = artifact_root / "audit" / LOCK_NAME
    if not path.is_file():
        return None
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        return None
    return payload


def apply_holdout_lock(records: list[ProjectRecord], anon_id: str) -> ProjectRecord | None:
    chosen = next((record for record in records if record.anon_id == anon_id), None)
    if chosen is None:
        return None
    for record in records:
        record.holdout = record.anon_id == anon_id
    return chosen
