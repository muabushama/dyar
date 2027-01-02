"""Independent certificate totals after formula evaluation. Not formula-support counts."""

from __future__ import annotations

import json
from pathlib import Path

from dyar_ai_engine.etl.tables import CanonicalBundle
from dyar_ai_engine.schema.values import Presence


def certificate_independence(bundle: CanonicalBundle) -> dict[str, object]:
    rows = [row for row in bundle.payment_certificates if row.split == "development"]
    present = [row for row in rows if row.total.presence is Presence.PRESENT]
    unknown = [row for row in rows if row.total.presence is Presence.UNKNOWN]
    missing = [row for row in rows if row.total.presence is Presence.MISSING]
    return {
        "development_certificates": len(rows),
        "independent_present": len(present),
        "unknown": len(unknown),
        "missing": len(missing),
        "ratio": f"{len(present)}/{len(rows)}" if rows else "0/0",
        "formula_support_is_not_reconciliation": True,
        "holdout_excluded": True,
    }


def write_certificate_independence(
    bundle: CanonicalBundle, artifact_root: Path, *, version: str
) -> dict[str, str]:
    payload = certificate_independence(bundle)
    path = artifact_root / "etl" / version / "certificate-independence.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    written = {f"{version}/certificate-independence.json": str(path)}
    if version != "v2":
        return written
    copy = artifact_root / "mvp" / "phase7a1" / "certificate-independence.json"
    copy.parent.mkdir(parents=True, exist_ok=True)
    copy.write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    return {**written, "phase7a1/certificate-independence.json": str(copy)}
