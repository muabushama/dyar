"""MLSTRUCT-FP: library is MIT; the dataset itself is form-gated and unverified."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from dyar_ai_engine.external.records import write_json

SOURCE_ID = "mlstruct-fp"
LIBRARY_LICENSE = "MIT"
DATASET_LICENSE = "unverified"


def ingest_mlstruct(raw_dir: Path, dest: Path) -> dict[str, Any]:
    dest.mkdir(parents=True, exist_ok=True)
    summary = {
        "source": SOURCE_ID,
        "library_license": LIBRARY_LICENSE,
        "dataset_license": DATASET_LICENSE,
        "status": "blocked-form-gated",
        "independent_projects": 0,
        "independent_floors": 0,
        "downloaded": False,
        "note": (
            "The Python loader is MIT. The 954-plan archive requires a Google Form "
            "and has no verified commercial dataset grant. Not downloaded."
        ),
        "form": "https://forms.gle/HigdGxngnTEvnNC37",
    }
    write_json(summary, dest / "summary.json")
    Path(raw_dir).mkdir(parents=True, exist_ok=True)
    return summary
