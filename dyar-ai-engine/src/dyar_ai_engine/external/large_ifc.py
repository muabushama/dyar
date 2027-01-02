"""Large-Scale IFC dataset: license verified, files embargoed until 2027-02-15."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

from dyar_ai_engine.external.records import write_json

SOURCE_ID = "large-scale-ifc"
LICENSE = "CC-BY-4.0"
DOI = "10.5281/zenodo.23319644"
EMBARGO = date(2027, 2, 15)
DELETED_PREDECESSOR = "10.5281/zenodo.20788323"


def inspect_record(path: Path, *, today: date | None = None) -> dict[str, Any]:
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    metadata = payload.get("metadata") or {}
    embargo = metadata.get("embargo_date")
    embargo_date = date.fromisoformat(str(embargo)[:10]) if embargo else EMBARGO
    now = today or date.today()
    files = payload.get("files") or []
    available = now >= embargo_date and bool(files)
    return {
        "source": SOURCE_ID,
        "license": LICENSE,
        "doi": DOI,
        "predecessor_deleted": DELETED_PREDECESSOR,
        "access_right": metadata.get("access_right"),
        "embargo_date": embargo_date.isoformat(),
        "file_count": len(files),
        "available": available,
        "independent_projects": 0,
        "status": "downloaded" if available else "embargoed",
        "note": (
            "CC BY 4.0. Derived from RPLAN layouts; raw RPLAN images are omitted. "
            "Files stay unused until the embargo lifts. Not counted as DYAR projects."
        ),
    }


def ingest_large_ifc(raw_dir: Path, dest: Path, *, today: date | None = None) -> dict[str, Any]:
    dest.mkdir(parents=True, exist_ok=True)
    record = Path(raw_dir) / "record.json"
    if not record.is_file():
        summary = {
            "source": SOURCE_ID,
            "license": LICENSE,
            "status": "missing_record",
            "available": False,
            "independent_projects": 0,
        }
        write_json(summary, dest / "summary.json")
        return summary
    summary = inspect_record(record, today=today)
    write_json(summary, dest / "summary.json")
    return summary
