"""Build etl/v3 from the development projects only: python -m dyar_ai_engine.etl.development"""

from __future__ import annotations

import json
import os
from pathlib import Path

from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.config import load_settings
from dyar_ai_engine.etl.extract import extract_projects, extract_workbooks
from dyar_ai_engine.etl.headers import REPEATED_POLICY_ENV
from dyar_ai_engine.etl.io import _write_version
from dyar_ai_engine.etl.tables import CanonicalBundle
from dyar_ai_engine.etl.validate import reconcile
from dyar_ai_engine.mvp.development import collect_development_projects, require_holdout_id


def build_v3(*, data_root: Path, artifact_root: Path, drive_folder_id: str) -> dict[str, int]:
    """Spreadsheet tables only. Never runs the audit, so the holdout lock cannot change."""
    if os.environ.get(REPEATED_POLICY_ENV):
        raise RuntimeError(f"unset {REPEATED_POLICY_ENV} before building v3")
    holdout_id = require_holdout_id(artifact_root)
    records = collect_development_projects(data_root, drive_folder_id, holdout_id)
    bundle = CanonicalBundle(holdout_anon_id=holdout_id, synthetic=False)
    extract_projects(records, bundle)
    extract_workbooks(records, bundle, HoldoutGuard(records))
    reconcile(bundle)
    _write_version(bundle, artifact_root / "etl" / "v3")
    return bundle.counts()


def main() -> int:
    settings = load_settings()
    if not settings.data_root or not settings.artifact_root or not settings.drive_folder_id:
        raise SystemExit("DYAR_DATA_ROOT, DYAR_ARTIFACT_ROOT and DYAR_DRIVE_FOLDER_ID are required")
    counts = build_v3(
        data_root=Path(settings.data_root),
        artifact_root=Path(settings.artifact_root),
        drive_folder_id=settings.drive_folder_id,
    )
    print(json.dumps(counts, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
