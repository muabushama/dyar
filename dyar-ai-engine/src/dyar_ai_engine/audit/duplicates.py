"""Duplicate projects from structure fingerprints. No target values."""

from __future__ import annotations

import hashlib
import json

from dyar_ai_engine.audit.identity import ProjectRecord
from dyar_ai_engine.audit.roles import COMPLETE_ROLES, REAL_COMPLETE_ROLES


def structure_fingerprint(record: ProjectRecord) -> str:
    rows = sorted(
        (str(item.role), item.path.name.lower(), item.size) for item in record.files
    )
    payload = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def mark_duplicates(
    records: list[ProjectRecord],
    *,
    require_project_info: bool = True,
) -> list[ProjectRecord]:
    groups: dict[str, list[ProjectRecord]] = {}
    for record in records:
        groups.setdefault(structure_fingerprint(record), []).append(record)
    for group in groups.values():
        if len(group) < 2:
            continue
        canonical = sorted(group, key=lambda item: item.anon_id)[0]
        for record in group:
            if record.anon_id != canonical.anon_id:
                record.duplicate_of = canonical.anon_id
    required = COMPLETE_ROLES if require_project_info else REAL_COMPLETE_ROLES
    for record in records:
        record.complete = record.roles >= required and record.duplicate_of is None
    return records
