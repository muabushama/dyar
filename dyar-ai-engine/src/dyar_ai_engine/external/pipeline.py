"""Run licensed global engineering acquisition and extraction. No DYAR re-ingest."""

from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path
from typing import Any

import pandas as pd

from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.external.acquire import (
    acquire_all,
    convert_resplan_isolated,
)
from dyar_ai_engine.external.factors import (
    combine_qty_factors,
    ratios_from_gni,
    ratios_from_resplan,
    write_factors,
)
from dyar_ai_engine.external.gni import ingest_gni
from dyar_ai_engine.external.large_ifc import ingest_large_ifc
from dyar_ai_engine.external.mlstruct import ingest_mlstruct
from dyar_ai_engine.external.records import write_json
from dyar_ai_engine.external.resplan import normalize_resplan, write_resplan_tables
from dyar_ai_engine.pricing.egypt import build_egyptian_book


def run_global_engineering(
    *,
    raw_root: Path,
    artifact_root: Path,
    acquire: bool = True,
) -> dict[str, Any]:
    raw_root = Path(raw_root)
    artifact_root = Path(artifact_root)
    raw_root.mkdir(parents=True, exist_ok=True)
    acquisition = acquire_all(raw_root) if acquire else _load_json(raw_root / "acquisition.json")
    engineering = artifact_root / "external" / "global-v1"
    engineering.mkdir(parents=True, exist_ok=True)

    resplan_summary = _run_resplan(raw_root / "resplan", engineering / "resplan")
    gni_summary = ingest_gni(raw_root / "gni-bim", engineering / "gni")
    large_summary = ingest_large_ifc(raw_root / "large-scale-ifc", engineering / "large-ifc")
    mlstruct_summary = ingest_mlstruct(raw_root / "mlstruct-fp", engineering / "mlstruct")

    resplan_rooms = _read_parquet(engineering / "resplan" / "rooms.parquet")
    resplan_walls = _read_parquet(engineering / "resplan" / "walls.parquet")
    gni_buildings = _read_parquet(engineering / "gni" / "buildings.parquet")
    existing_factors = {}
    existing_path = artifact_root / "external" / "qty_factors.json"
    if existing_path.is_file():
        existing_factors = json.loads(existing_path.read_text(encoding="utf-8"))
    factors = combine_qty_factors(
        swiss_existing=existing_factors,
        resplan=ratios_from_resplan(resplan_rooms, resplan_walls),
        gni=ratios_from_gni(gni_buildings),
    )
    write_factors(factors, engineering / "qty_factors.json")

    lock = load_holdout_lock(artifact_root) or {}
    holdout_id = str(lock.get("anon_id") or "")
    price_summary = build_egyptian_book(
        book_path=artifact_root / "pricing" / "egypt-v1.sqlite",
        capmas_parquet=_first_file(
            raw_root / "capmas-egypt-retail", ("prices.parquet", "train-00000-of-00001.parquet")
        ),
        dyar_history=artifact_root / "etl" / "v3" / "price_history.parquet",
        holdout_id=holdout_id,
        manifest_path=engineering / "egypt-price-manifest.json",
    )

    counts = {
        "resplan_plans": resplan_summary.get("independent_plans", 0),
        "resplan_independent_projects": 0,
        "gni_ifc_files": gni_summary.get("independent_ifc_files", 0),
        "gni_independent_projects": 0,
        "large_ifc_available": bool(large_summary.get("available")),
        "mlstruct_downloaded": False,
        "capmas_inserted": _source_inserted(price_summary, "capmas"),
        "dyar_history_inserted": _source_inserted(price_summary, "dyar-development-history"),
        "dyar_development_projects": 8,
        "holdout_trained": False,
    }
    payload = {
        "acquisition": acquisition,
        "resplan": resplan_summary,
        "gni": gni_summary,
        "large_ifc": large_summary,
        "mlstruct": mlstruct_summary,
        "factors": factors,
        "egyptian_prices": price_summary.get("coverage"),
        "counts": counts,
        "foreign_rates_converted_to_egp": False,
        "ninth_project_trained": False,
        "banner": "مستخلص متوقع — غير معتمد للصرف",
    }
    write_json(payload, engineering / "run.json")
    return payload


def _run_resplan(raw_dir: Path, dest: Path) -> dict[str, Any]:
    jsonl = dest / "plans.jsonl"
    pickle_path = _find_pickle(raw_dir)
    split = raw_dir / "split.json"
    if pickle_path is not None and not jsonl.is_file():
        convert_resplan_isolated(
            pickle_path,
            jsonl,
            split_json=split if split.is_file() else None,
            python_exe=Path(sys.executable),
        )
    elif not jsonl.is_file():
        zip_path = raw_dir / "ResPlan.zip"
        if zip_path.is_file():
            extract_dir = raw_dir / "unzipped"
            extract_dir.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(zip_path) as archive:
                archive.extractall(extract_dir)
            pickle_path = _find_pickle(extract_dir)
            if pickle_path is not None:
                convert_resplan_isolated(
                    pickle_path,
                    jsonl,
                    split_json=split if split.is_file() else None,
                    python_exe=Path(sys.executable),
                )
    if not jsonl.is_file():
        dest.mkdir(parents=True, exist_ok=True)
        summary = {
            "source": "resplan",
            "status": "missing",
            "independent_plans": 0,
            "independent_projects": 0,
        }
        write_json(summary, dest / "summary.json")
        return summary
    payload = normalize_resplan(jsonl)
    return write_resplan_tables(payload, dest)


def _find_pickle(root: Path) -> Path | None:
    if not root.is_dir():
        return None
    for path in root.rglob("*.pkl"):
        return path
    for path in root.rglob("*.pickle"):
        return path
    return None


def _first_file(root: Path, names: tuple[str, ...]) -> Path | None:
    for name in names:
        path = root / name
        if path.is_file():
            return path
    if root.is_dir():
        for path in root.glob("*.parquet"):
            return path
    return None


def _read_parquet(path: Path) -> pd.DataFrame:
    if path.is_file():
        return pd.read_parquet(path)
    return pd.DataFrame()


def _load_json(path: Path) -> dict[str, Any]:
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8"))
    return {"sources": [], "note": "acquisition.json missing"}


def _source_inserted(summary: dict[str, Any], name: str) -> int:
    for item in summary.get("sources") or ():
        if item.get("source") == name:
            return int(item.get("inserted") or 0)
    return 0
