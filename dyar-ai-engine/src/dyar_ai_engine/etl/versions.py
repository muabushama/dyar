"""Which ETL tables a run reads. One choice covers training rows, targets and prices."""

from __future__ import annotations

import os
from pathlib import Path

ETL_VERSION_ENV = "DYAR_ETL_VERSION"
DEFAULT_ETL_VERSION = "v2"
# v2: documented tables, repeated quantity headers resolved to the last column.
# v3: the same workbooks with repeated quantity headers settled by the sheet.
ETL_VERSIONS = ("v2", "v3")


def resolve_etl_version(version: str | None = None) -> str:
    chosen = version or os.environ.get(ETL_VERSION_ENV, "").strip() or DEFAULT_ETL_VERSION
    if chosen not in ETL_VERSIONS:
        raise ValueError(f"unknown ETL version {chosen!r}; expected one of {ETL_VERSIONS}")
    return chosen


def etl_root(artifact_root: Path, version: str | None = None) -> Path:
    """Fails on absent tables, so a run never mixes versions or scores without prices."""
    chosen = resolve_etl_version(version)
    root = Path(artifact_root) / "etl" / chosen
    if not (root / "contracted_quantities.parquet").is_file():
        raise FileNotFoundError(f"ETL {chosen} tables missing: {root}")
    return root
