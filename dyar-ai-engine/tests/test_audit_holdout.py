from pathlib import Path

import pytest
from openpyxl import load_workbook

from dyar_ai_engine.audit.duplicates import mark_duplicates
from dyar_ai_engine.audit.errors import HoldoutIsolationError
from dyar_ai_engine.audit.identity import collect_project, list_project_folders
from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.audit.pipeline import run_audit
from dyar_ai_engine.audit.roles import TARGET_ROLES, FileRole
from dyar_ai_engine.audit.split import choose_holdout
from dyar_ai_engine.audit.synthetic import DATASET_ID, write_synthetic_audit_corpus
from dyar_ai_engine.cli import main


def _records(tree: Path):
    records = [
        collect_project(tree, folder, dataset_id=DATASET_ID)
        for folder in list_project_folders(tree)
    ]
    mark_duplicates(records)
    return records


def test_anonymous_ids_stable_and_holdout_ignores_targets(tmp_path: Path) -> None:
    tree = write_synthetic_audit_corpus(tmp_path / "corpus")
    first = _records(tree)
    choose_holdout(first)
    ids = {rec.relative_path: rec.anon_id for rec in first}
    holdout = next(rec for rec in first if rec.holdout)

    cert = next(
        item.path
        for rec in first
        if rec.holdout
        for item in rec.files
        if item.role is FileRole.XLSX_CERTIFICATE
    )
    book = load_workbook(cert)
    sheet = book.active
    assert sheet is not None
    sheet["F2"] = 1_000_000
    book.save(cert)

    second = _records(tree)
    choose_holdout(second)
    again = {rec.relative_path: rec.anon_id for rec in second}
    assert again == ids
    holdout2 = next(rec for rec in second if rec.holdout)
    assert holdout2.anon_id == holdout.anon_id
    assert holdout.complete


def test_holdout_target_contents_blocked_from_development_tools(tmp_path: Path) -> None:
    tree = write_synthetic_audit_corpus(tmp_path / "corpus")
    records = _records(tree)
    choose_holdout(records)
    guard = HoldoutGuard(records)
    holdout = next(rec for rec in records if rec.holdout)
    target = next(item for item in holdout.files if item.role in TARGET_ROLES)
    with pytest.raises(HoldoutIsolationError):
        guard.read_bytes(target.path)
    assert guard.blocked_reads
    dev = next(rec for rec in records if not rec.holdout and rec.complete)
    info = next(item for item in dev.files if item.role is FileRole.PROJECT_INFO)
    payload = guard.read_bytes(info.path)
    assert b"SYNTHETIC" in payload


def test_pipeline_skips_holdout_xlsx(tmp_path: Path) -> None:
    result = run_audit(
        data_root=tmp_path / "data",
        artifact_root=tmp_path / "artifacts",
        synthetic=True,
        tree_root=tmp_path / "data" / "corpus",
    )
    assert result.synthetic is True
    assert result.holdout_anon_id
    assert result.originals_unmodified is True
    assert result.counts["projects"] == 5
    assert result.counts["duplicates"] == 1
    assert result.counts["holdout_locked"] == 1
    assert result.counts["complete_eligible"] >= 2
    holdout_target_issues = [
        issue
        for issue in result.issues
        if issue.anon_id == result.holdout_anon_id and issue.role in {str(r) for r in TARGET_ROLES}
    ]
    assert holdout_target_issues == []
    lock = (tmp_path / "artifacts" / "audit" / "holdout-lock.json").read_text(encoding="utf-8")
    assert '"target_values_used": false' in lock
    private = Path(result.private_report_path or "")
    text = private.read_text(encoding="utf-8")
    assert "BEGIN PRIVATE KEY" not in text
    assert "target_values_used_for_split" in text


def test_cli_audit_synthetic(tmp_path: Path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_DATA_ROOT", str(tmp_path / "data"))
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    code = main(["audit", "--synthetic"])
    assert code == 0
    payload = __import__("json").loads(capsys.readouterr().out)
    assert payload["synthetic"] is True
    assert payload["holdout_locked"] is True
    assert payload["target_values_used_for_split"] is False
