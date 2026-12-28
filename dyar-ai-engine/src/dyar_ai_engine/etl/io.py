"""Write canonical tables to DYAR_ARTIFACT_ROOT. Never commit these files."""

from __future__ import annotations

import json
import shutil
from decimal import Decimal
from pathlib import Path
from typing import Any

import pandas as pd
from pydantic import BaseModel

from dyar_ai_engine.etl.tables import CanonicalBundle
from dyar_ai_engine.schema.canonical import CANONICAL_TABLES
from dyar_ai_engine.schema.values import ObservedDecimal


def _jsonable(value: Any) -> Any:
    if isinstance(value, ObservedDecimal):
        payload = value.model_dump(mode="json")
        if value.value is not None:
            payload["value"] = str(value.value)
        return payload
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, BaseModel):
        return {key: _jsonable(val) for key, val in value.model_dump().items()}
    if isinstance(value, dict):
        return {key: _jsonable(val) for key, val in value.items()}
    if isinstance(value, list):
        return [_jsonable(item) for item in value]
    return value


def write_bundle(bundle: CanonicalBundle, artifact_root: Path) -> dict[str, str]:
    written: dict[str, str] = {}
    previous = artifact_root / "etl" / "v1" / "etl-summary.json"
    preserved = artifact_root / "etl" / "v1-preserved"
    if previous.is_file() and not preserved.exists():
        preserved.mkdir(parents=True, exist_ok=True)
        (preserved / "etl-summary.json").write_text(
            previous.read_text(encoding="utf-8"), encoding="utf-8"
        )
    v2 = artifact_root / "etl" / "v2"
    v2_keep = artifact_root / "etl" / "v2-before-7a1"
    if v2.is_dir() and not v2_keep.exists():
        shutil.copytree(v2, v2_keep)
    for version in ("v1", "v2"):
        written.update(_write_version(bundle, artifact_root / "etl" / version))
    return written


def _write_version(bundle: CanonicalBundle, directory: Path) -> dict[str, str]:
    directory.mkdir(parents=True, exist_ok=True)
    written: dict[str, str] = {}
    for name in (*CANONICAL_TABLES, "reconciliation"):
        rows = [_jsonable(row) for row in getattr(bundle, name)]
        jsonl = directory / f"{name}.jsonl"
        with jsonl.open("w", encoding="utf-8") as handle:
            for row in rows:
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        written[f"{directory.name}/{name}.jsonl"] = str(jsonl)
        frame = pd.json_normalize(rows, sep=".") if rows else pd.DataFrame()
        parquet = directory / f"{name}.parquet"
        frame.to_parquet(parquet, index=False, engine="pyarrow")
        written[f"{directory.name}/{name}.parquet"] = str(parquet)
    summary = {
        "synthetic": bundle.synthetic,
        "holdout_anon_id": bundle.holdout_anon_id,
        "counts": bundle.counts(),
        "holdout_targets_extracted": False,
        "skipped_holdout_targets": bundle.skipped_holdout_targets,
        "training": False,
        "version": directory.name,
    }
    summary_path = directory / "etl-summary.json"
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    written[f"{directory.name}/etl-summary.json"] = str(summary_path)
    return written
