"""Audit pipeline: identity → duplicates → holdout lock → development-only content audit."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from dyar_ai_engine.audit.duplicates import mark_duplicates
from dyar_ai_engine.audit.errors import AuditBlockedError
from dyar_ai_engine.audit.identity import (
    ProjectRecord,
    anonymous_project_id,
    collect_project,
    collect_unlocked_projects,
    list_project_folders,
)
from dyar_ai_engine.audit.integrity import IntegrityResult, load_latest_manifest, verify_manifest
from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.audit.issues import Issue, IssueCode, count_codes
from dyar_ai_engine.audit.pdf_roles import refine_pdf_roles
from dyar_ai_engine.audit.pdfs import audit_pdf
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.audit.split import (
    LOCK_NAME,
    apply_holdout_lock,
    choose_holdout,
    write_holdout_lock,
)
from dyar_ai_engine.audit.synthetic import DATASET_ID, write_synthetic_audit_corpus
from dyar_ai_engine.audit.xlsx import audit_xlsx
from dyar_ai_engine.drive.sealed import (
    UNKNOWN_FOLDER,
    HoldoutLockError,
    locked_development_ids,
    resolve_locked_id,
)


@dataclass
class AuditResult:
    dataset_id: str
    synthetic: bool
    projects: list[ProjectRecord]
    holdout_anon_id: str | None
    issues: list[Issue]
    integrity: IntegrityResult | None
    lock_path: str | None
    private_report_path: str | None
    originals_unmodified: bool = True
    counts: dict[str, int] = field(default_factory=dict)
    issue_counts: dict[str, int] = field(default_factory=dict)


def run_audit(
    *,
    data_root: Path,
    artifact_root: Path,
    synthetic: bool = False,
    tree_root: Path | None = None,
    dataset_id: str | None = None,
) -> AuditResult:
    artifact_root.mkdir(parents=True, exist_ok=True)
    if synthetic:
        resolved_tree = tree_root or (data_root / "synthetic" / "audit-corpus")
        write_synthetic_audit_corpus(resolved_tree)
        resolved_dataset = DATASET_ID
    else:
        resolved_tree = tree_root
        if resolved_tree is None:
            raise AuditBlockedError(
                "No local dataset tree. Set DYAR_DATA_ROOT after sync, or pass --synthetic."
            )
        if not resolved_tree.is_dir():
            raise AuditBlockedError(
                "DYAR_DATA_ROOT tree is missing. Run sync after owner Drive setup, "
                "or pass --synthetic."
            )
        resolved_dataset = dataset_id or "drive-real"

    locked_folder = None
    if synthetic:
        records = [
            collect_project(resolved_tree, folder, dataset_id=resolved_dataset)
            for folder in list_project_folders(resolved_tree)
        ]
    else:
        locked_id, locked_folder = _require_locked_folder(
            artifact_root, resolved_tree, resolved_dataset
        )
        records = collect_unlocked_projects(
            resolved_tree, dataset_id=resolved_dataset, locked_id=locked_id
        )
    before_hashes = _snapshot(resolved_tree, skip_folder=locked_folder)
    integrity = None
    manifest = load_latest_manifest(artifact_root)
    if manifest is not None:
        integrity = verify_manifest(manifest, data_root=data_root, skip_folder=locked_folder)

    if not synthetic:
        refine_pdf_roles(records)
    mark_duplicates(records, require_project_info=synthetic)
    lock_path = None
    if synthetic:
        chosen = choose_holdout(records)
        if chosen is not None:
            lock_path = str(write_holdout_lock(artifact_root, records, chosen))
    else:
        chosen = apply_holdout_lock(records, locked_id)
        lock_path = str(artifact_root / "audit" / LOCK_NAME)
    guard = HoldoutGuard(records)
    if not synthetic:
        _extract_development_archives(records, artifact_root, guard)
    issues = _structure_issues(records)
    if integrity is not None and (integrity.missing or integrity.mismatched):
        issues.append(
            Issue(
                code=IssueCode.INTEGRITY_MISMATCH,
                anon_id="dataset",
                role="manifest",
                detail="manifest vs local files",
            )
        )
    issues.extend(_content_audit(records, guard))
    after_hashes = _snapshot(resolved_tree, skip_folder=locked_folder)
    unmodified = before_hashes == after_hashes
    if not unmodified:
        issues.append(
            Issue(
                code=IssueCode.INTEGRITY_MISMATCH,
                anon_id="dataset",
                role="originals",
                detail="audit modified source files",
            )
        )

    counts = {
        "projects": len(records),
        "complete_eligible": sum(1 for rec in records if rec.complete),
        "duplicates": sum(1 for rec in records if rec.duplicate_of),
        "holdout_locked": 1 if chosen is not None else 0,
        "development": sum(1 for rec in records if not rec.holdout and rec.duplicate_of is None),
        "issues": len(issues),
    }
    result = AuditResult(
        dataset_id=resolved_dataset,
        synthetic=synthetic,
        projects=records,
        holdout_anon_id=chosen.anon_id if chosen else None,
        issues=issues,
        integrity=integrity,
        lock_path=lock_path,
        private_report_path=None,
        originals_unmodified=unmodified,
        counts=counts,
        issue_counts=count_codes(issues),
    )
    result.private_report_path = str(_write_private_report(artifact_root, result, guard))
    return result


def _structure_issues(records: list[ProjectRecord]) -> list[Issue]:
    issues: list[Issue] = []
    for record in records:
        roles = record.roles
        if FileRole.PROJECT_INFO not in roles:
            issues.append(_issue(IssueCode.MISSING_PROJECT_INFO, record))
        if FileRole.PDF_2D not in roles:
            issues.append(_issue(IssueCode.MISSING_2D_PDF, record))
        if FileRole.PDF_3D not in roles:
            issues.append(_issue(IssueCode.MISSING_3D_PDF, record))
        if FileRole.XLSX_CERTIFICATE not in roles:
            issues.append(_issue(IssueCode.MISSING_XLSX_CERTIFICATE, record))
        if FileRole.BOQ not in roles:
            issues.append(_issue(IssueCode.MISSING_ORIGINAL_BOQ, record))
        if record.duplicate_of:
            issues.append(_issue(IssueCode.DUPLICATE_PROJECT, record, record.duplicate_of))
        if any(item.post_construction for item in record.files):
            issues.append(_issue(IssueCode.POST_CONSTRUCTION, record))
        if not record.complete and record.duplicate_of is None:
            issues.append(_issue(IssueCode.INCOMPLETE_SCOPE, record))
    return issues


def _content_audit(records: list[ProjectRecord], guard: HoldoutGuard) -> list[Issue]:
    issues: list[Issue] = []
    holdout_id = next((rec.anon_id for rec in records if rec.holdout), None)
    for record in records:
        if record.holdout:
            continue
        for item in record.files:
            if item.role in {FileRole.XLSX_CERTIFICATE, FileRole.BOQ}:
                if guard.is_holdout_target(item.path):
                    continue
                issues.extend(audit_xlsx(item.path, anon_id=record.anon_id, role=item.role))
            elif item.role in {FileRole.PDF_2D, FileRole.PDF_3D}:
                issues.extend(audit_pdf(item.path, anon_id=record.anon_id, role=item.role))
            elif item.role is FileRole.PROJECT_INFO:
                text = guard.read_bytes(item.path).decode("utf-8", errors="replace")
                if holdout_id and holdout_id in text:
                    issues.append(
                        Issue(
                            code=IssueCode.TARGET_LEAKAGE,
                            anon_id=record.anon_id,
                            role=str(item.role),
                            detail="holdout id found in development project info",
                        )
                    )
    return issues


def _issue(code: IssueCode, record: ProjectRecord, detail: str = "") -> Issue:
    return Issue(code=code, anon_id=record.anon_id, role="project", detail=detail)


def _snapshot(tree: Path, *, skip_folder: str | None) -> dict[str, tuple[int, str]]:
    from dyar_ai_engine.drive.checksums import sha256_file

    mapping: dict[str, tuple[int, str]] = {}
    for top in tree.iterdir():
        if top.name == skip_folder:
            continue
        for path in (top,) if top.is_file() else top.rglob("*"):
            if path.is_file():
                relative = path.relative_to(tree).as_posix()
                mapping[relative] = (path.stat().st_size, sha256_file(path))
    return mapping


def _require_locked_folder(artifact_root: Path, tree: Path, dataset_id: str) -> tuple[str, str]:
    """The locked id and its folder name. Real data is never audited under a guessed holdout."""
    try:
        locked_id = resolve_locked_id(artifact_root, None)
        known = locked_development_ids(artifact_root)
    except HoldoutLockError as exc:
        raise AuditBlockedError(str(exc)) from exc
    if locked_id is None or known is None:
        raise AuditBlockedError(
            "No holdout lock. Run `sync --development-only --locked-id <id>` first. "
            "A holdout is never chosen automatically for real data."
        )
    by_id = {
        anonymous_project_id(dataset_id, folder.relative_to(tree).as_posix()): folder.name
        for folder in list_project_folders(tree)
    }
    if set(by_id) - known - {locked_id}:
        raise AuditBlockedError(UNKNOWN_FOLDER)
    if locked_id not in by_id:
        raise AuditBlockedError(
            "The locked project is missing from the dataset tree. The lock was not changed. "
            "Run `sync --development-only` to restore its empty folder."
        )
    return locked_id, by_id[locked_id]


def _write_private_report(artifact_root: Path, result: AuditResult, guard: HoldoutGuard) -> Path:
    directory = artifact_root / "audit"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / "private-audit-report.json"
    payload = {
        "dataset_id": result.dataset_id,
        "synthetic": result.synthetic,
        "holdout_anon_id": result.holdout_anon_id,
        "target_values_used_for_split": False,
        "originals_unmodified": result.originals_unmodified,
        "counts": result.counts,
        "issue_counts": result.issue_counts,
        "blocked_holdout_reads": guard.blocked_reads,
        "projects": [
            {
                "anon_id": rec.anon_id,
                "complete": rec.complete,
                "holdout": rec.holdout,
                "duplicate_of": rec.duplicate_of,
                "file_count": len(rec.files),
                "roles": sorted(str(role) for role in rec.roles),
            }
            for rec in result.projects
        ],
        "issues": [
            {
                "code": str(issue.code),
                "anon_id": issue.anon_id,
                "role": issue.role,
                "detail": issue.detail,
            }
            for issue in result.issues
        ],
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def _extract_development_archives(
    records: list[ProjectRecord],
    artifact_root: Path,
    guard: HoldoutGuard,
) -> None:
    from dyar_ai_engine.audit.identity import ProjectFile
    from dyar_ai_engine.audit.roles import classify_role, guess_mime
    from dyar_ai_engine.drive.checksums import sha256_file
    from dyar_ai_engine.etl.archives import ArchiveSafetyError, safe_extract_zip

    for record in records:
        if record.holdout:
            continue
        for item in list(record.files):
            if not item.relative_path.lower().endswith(".zip"):
                continue
            if guard.is_holdout_target(item.path):
                continue
            dest = artifact_root / "archives" / record.anon_id / (item.sha256[:12] or "zip")
            try:
                members = safe_extract_zip(item.path, dest)
            except ArchiveSafetyError:
                continue
            for member in members:
                if member.skipped or not member.dest.is_file():
                    continue
                rel = f"{record.relative_path}/extracted/{member.inner_name}"
                mime = guess_mime(member.inner_name)
                record.files.append(
                    ProjectFile(
                        relative_path=rel,
                        path=member.dest,
                        role=classify_role(rel, mime),
                        mime_type=mime,
                        size=member.size,
                        sha256=sha256_file(member.dest),
                    )
                )
