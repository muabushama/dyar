"""Write canonical tables to DYAR_ARTIFACT_ROOT. Never commit these files."""

from __future__ import annotations

import json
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
    directory = artifact_root / "etl" / "v1"
    directory.mkdir(parents=True, exist_ok=True)
    written: dict[str, str] = {}
    for name in (*CANONICAL_TABLES, "reconciliation"):
        rows = [_jsonable(row) for row in getattr(bundle, name)]
        jsonl = directory / f"{name}.jsonl"
        with jsonl.open("w", encoding="utf-8") as handle:
            for row in rows:
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        written[f"{name}.jsonl"] = str(jsonl)
        frame = pd.json_normalize(rows, sep=".") if rows else pd.DataFrame()
        parquet = directory / f"{name}.parquet"
        frame.to_parquet(parquet, index=False, engine="pyarrow")
        written[f"{name}.parquet"] = str(parquet)
    summary = {
        "synthetic": bundle.synthetic,
        "holdout_anon_id": bundle.holdout_anon_id,
        "counts": bundle.counts(),
        "holdout_targets_extracted": False,
        "skipped_holdout_targets": bundle.skipped_holdout_targets,
        "training": False,
    }
    summary_path = directory / "etl-summary.json"
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    written["etl-summary.json"] = str(summary_path)
    return written
