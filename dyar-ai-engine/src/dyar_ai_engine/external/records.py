"""Shared record helpers for external datasets: label status, hashes, table output."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal

import pandas as pd

LabelStatus = Literal["actual", "derived", "provisional", "unresolved"]
LABEL_STATUSES: frozenset[str] = frozenset({"actual", "derived", "provisional", "unresolved"})


def require_status(value: str) -> str:
    if value not in LABEL_STATUSES:
        raise ValueError(f"unknown label status: {value}")
    return value


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def decimal_text(value: object, *, places: int = 6) -> str | None:
    """Plain decimal text. A missing value stays missing; zero stays zero."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        value = value.strip()
        if not value:
            return None
    try:
        number = Decimal(str(value))
    except Exception:
        return None
    if not number.is_finite():
        return None
    text = format(round(number, places), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def write_table(rows: Iterable[dict[str, Any]] | pd.DataFrame, stem: Path) -> dict[str, Any]:
    """Write one table as CSV and Parquet and return its manifest entry."""
    frame = rows if isinstance(rows, pd.DataFrame) else pd.DataFrame(list(rows))
    stem.parent.mkdir(parents=True, exist_ok=True)
    csv_path = stem.with_name(stem.name + ".csv")
    parquet_path = stem.with_name(stem.name + ".parquet")
    frame.to_csv(csv_path, index=False, encoding="utf-8")
    frame.to_parquet(parquet_path, index=False, compression="zstd")
    return {"rows": int(len(frame)), "files": [csv_path.name, parquet_path.name]}


def write_json(payload: object, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8"
    )


def hash_tree(root: Path, *, skip: tuple[str, ...] = ("SHA256SUMS",)) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for path in sorted(Path(root).rglob("*")):
        if path.is_file() and path.name not in skip:
            out[path.relative_to(root).as_posix()] = {
                "bytes": path.stat().st_size,
                "sha256": sha256_file(path),
            }
    return out
