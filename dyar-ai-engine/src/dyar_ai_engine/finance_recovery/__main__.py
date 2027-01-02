"""Private run: `python -m dyar_ai_engine.finance_recovery --output DIR`. No uploads."""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path
from typing import Any

from openpyxl import Workbook, load_workbook

from dyar_ai_engine.audit.identity import (
    FileRole,
    ProjectRecord,
    anonymous_project_id,
    collect_project,
    list_project_folders,
)
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.config import load_settings
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.finance_recovery.datasets import DocumentText, SheetCase, Tables, build_tables
from dyar_ai_engine.finance_recovery.documents import pdf_text
from dyar_ai_engine.finance_recovery.owner_requests import owner_requests
from dyar_ai_engine.finance_recovery.sheet import read_sheet
from dyar_ai_engine.finance_recovery.support import IS1_DEFINITION, assess, settle

VERSION = "finance-recovery-v1"
DATASET_ID = "drive-real"
SHEET_ROLES = {FileRole.BOQ, FileRole.XLSX_CERTIFICATE}


def development_records(
    data_root: Path, folder_id: str, artifact_root: Path
) -> list[ProjectRecord]:
    """Only ids the lock names as development. Any other folder is not walked or hashed."""
    lock = load_holdout_lock(artifact_root)
    allowed = set(lock.get("development_anon_ids") or []) if lock else set()
    if not lock or not lock.get("anon_id") or not allowed or lock["anon_id"] in allowed:
        raise RuntimeError("holdout lock is missing or unusable; refusing to read project data")
    tree = dataset_tree_root(data_root, folder_id)
    return [
        collect_project(tree, folder, dataset_id=DATASET_ID)
        for folder in list_project_folders(tree)
        if anonymous_project_id(DATASET_ID, folder.relative_to(tree).as_posix()) in allowed
    ]


def read_cases(records: list[ProjectRecord]) -> tuple[list[SheetCase], dict[str, int]]:
    cases: list[SheetCase] = []
    skipped: Counter[str] = Counter()
    for record in records:
        for item in record.files:
            if item.path.suffix.lower() != ".xlsx" or item.role not in SHEET_ROLES:
                continue
            formulas = load_workbook(item.path, data_only=False, keep_links=False)
            cached = load_workbook(item.path, data_only=True, keep_links=False)
            for index, sheet in enumerate(formulas.worksheets):
                found = read_sheet(sheet, contract_file=item.role is FileRole.BOQ)
                if found is None:
                    skipped["sheet_without_price_table"] += 1
                    continue
                cases.append(
                    SheetCase(
                        anon_id=record.anon_id,
                        sheet_ref=f"{record.anon_id}/{item.sha256[:12]}/{index}",
                        source_sha256=item.sha256,
                        sheet=found,
                        assessment=assess(found, cached.worksheets[index]),
                        settlement=settle(found),
                    )
                )
    return cases, dict(skipped)


def read_documents(
    records: list[ProjectRecord], projects: set[str]
) -> tuple[list[DocumentText], dict[str, int]]:
    documents: list[DocumentText] = []
    counts: Counter[str] = Counter()
    for record in records:
        for item in record.files if record.anon_id in projects else []:
            if item.path.suffix.lower() != ".pdf":
                continue
            text, unread = pdf_text(item.path)
            counts["pdfs"] += 1
            counts["pdfs_without_text"] += not text.strip()
            counts["pages_unread"] += unread
            documents.append(DocumentText(record.anon_id, item.sha256, text))
    return documents, dict(counts)


def write_outputs(
    output: Path, tables: Tables, requests: list[dict[str, Any]], summary: dict[str, Any]
) -> dict[str, Any]:
    output.mkdir(parents=True, exist_ok=True)
    files: dict[str, Any] = {}
    for name, rows in tables.rows.items():
        text = "".join(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n" for row in rows)
        path = output / f"{name}.jsonl"
        path.write_text(text, encoding="utf-8")
        files[path.name] = {
            "rows": len(rows),
            "projects": len({row["anon_id"] for row in rows if "anon_id" in row}) or None,
            "eligible_rows": sum(bool(row.get("training_eligible")) for row in rows),
            "eligible_projects": len(
                {row["anon_id"] for row in rows if row.get("training_eligible")}
            ),
            "label_status": dict(Counter(row.get("label_status", "none") for row in rows)),
            "sha256": hashlib.sha256(text.encode()).hexdigest(),
        }
    _write_requests(output / "owner_requests.xlsx", requests)
    manifest = {
        "version": VERSION,
        "definition": IS1_DEFINITION,
        "source": "company project files, development projects only",
        "licence": "company-internal; not for redistribution",
        "domain": "interior finishing and construction, Egypt",
        "currency": "EGP",
        "label_status_meaning": {
            "actual": "number typed in an issued certificate or contract; no receipt was seen",
            "derived": "recomputed from stored operands, and every available check passed",
            "provisional": "expected, requested, planned, undated or in conflict",
            "unresolved": "an operand is blank",
        },
        "split": "development only; group by anon_id",
        "owner_requests": len(requests),
        "unresolved_cost_sheets": tables.unresolved_cost_sheets,
        "summary": summary,
        "files": files,
    }
    (output / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return manifest


def _as_text(value: Any) -> Any:
    """Source text must never become a live formula in the new workbook."""
    risky = isinstance(value, str) and value.startswith(("=", "+", "-", "@"))
    return f"'{value}" if risky else value


def _write_requests(path: Path, requests: list[dict[str, Any]]) -> None:
    book = Workbook()
    sheet = book.active
    sheet.title = "Requests"
    columns = [
        "priority", "anon_id", "source_file", "sheet", "cell", "item", "problem", "supply",
        "owner_answer",
    ]  # fmt: skip
    sheet.append(columns)
    for row in requests:
        sheet.append([_as_text(row.get(name, "")) for name in columns])
    for column, width in zip("ABCDEFGHI", (9, 20, 34, 28, 18, 50, 46, 50, 30), strict=True):
        sheet.column_dimensions[column].width = width
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    book.save(path)


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m dyar_ai_engine.finance_recovery")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    settings = load_settings()
    if not settings.data_root or not settings.artifact_root:
        parser.error("DYAR_DATA_ROOT and DYAR_ARTIFACT_ROOT are required")
    artifact_root = Path(settings.artifact_root)
    records = development_records(Path(settings.data_root), settings.drive_folder_id, artifact_root)
    cases, skipped = read_cases(records)
    contracts = {case.anon_id for case in cases if case.sheet.kind == "contract_boq"}
    documents, document_counts = read_documents(records, contracts)
    tables = build_tables(cases, documents)
    requests = owner_requests(cases, tables.rows)
    names = {item.sha256: item.path.name for record in records for item in record.files}
    shas = {case.sheet_ref: case.source_sha256 for case in cases}
    for row in requests:
        row["source_file"] = names[shas[row["sheet_ref"]]]
    summary = {
        "projects_read": len(records),
        "sheets_read": len(cases),
        "sheets_skipped": skipped,
        "contract_project_documents": document_counts,
        "support": dict(Counter(case.assessment.support for case in cases)),
    }
    manifest = write_outputs(args.output, tables, requests, summary)
    print(json.dumps({"summary": summary, "files": manifest["files"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
