"""Synthetic-only fixtures. Never derived from the real Drive dataset."""

from __future__ import annotations

import csv
import json
from decimal import Decimal
from pathlib import Path

from pypdf import PdfWriter

from dyar_ai_engine.provenance import ObservationKind, QuantityRecord, synthetic_provenance

SYNTHETIC_PROJECT = "SYNTH-VILLA-001"
SYNTHETIC_MARKER = "SYNTHETIC"


def package_fixture_dir() -> Path:
    return Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "synthetic"


def load_synthetic_boq_rows(path: Path | None = None) -> list[dict[str, str]]:
    csv_path = path or (package_fixture_dir() / "boq_lines.csv")
    with csv_path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def load_synthetic_quantities(path: Path | None = None) -> list[QuantityRecord]:
    records: list[QuantityRecord] = []
    for row in load_synthetic_boq_rows(path):
        raw = row["quantity"].strip()
        value = Decimal(raw) if raw else None
        records.append(
            QuantityRecord(
                description=row["description"],
                unit=row["unit"],
                value=value,
                provenance=synthetic_provenance(
                    ObservationKind(row["kind"]),
                    source_uri=f"synthetic://{row['line_id']}",
                ),
            )
        )
    return records


def write_synthetic_pdf(path: Path) -> Path:
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    writer.add_metadata({"/Title": "SYNTHETIC DYAR fixture — not production data"})
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def write_workspace_fixtures(target: Path) -> dict[str, str]:
    """Copy/generate labelled synthetic files into an output directory."""
    source = package_fixture_dir()
    target.mkdir(parents=True, exist_ok=True)
    written: dict[str, str] = {}
    for name in ("README.md", "boq_lines.csv", "catalog.csv", "provenance.json"):
        dest = target / name
        dest.write_bytes((source / name).read_bytes())
        written[name] = str(dest)
    pdf_path = write_synthetic_pdf(target / "synthetic-note.pdf")
    written["synthetic-note.pdf"] = str(pdf_path)
    manifest = {
        "marker": SYNTHETIC_MARKER,
        "project_code": SYNTHETIC_PROJECT,
        "files": sorted(written),
    }
    manifest_path = target / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    written["manifest.json"] = str(manifest_path)
    return written
