import json
from pathlib import Path

from dyar_ai_engine.audit.roles import TARGET_ROLES, FileRole
from dyar_ai_engine.cli import main
from dyar_ai_engine.etl.extract import allocate_project_scope_to_rooms
from dyar_ai_engine.etl.pipeline import run_etl
from dyar_ai_engine.schema.canonical import CANONICAL_TABLES
from dyar_ai_engine.schema.values import Presence


def test_schedule_is_not_a_holdout_target_role() -> None:
    assert FileRole.SCHEDULE not in TARGET_ROLES
    assert FileRole.BOQ in TARGET_ROLES
    assert FileRole.XLSX_CERTIFICATE in TARGET_ROLES


def test_etl_synthetic_skips_holdout_targets(tmp_path: Path) -> None:
    result = run_etl(
        data_root=tmp_path / "data",
        artifact_root=tmp_path / "artifacts",
        synthetic=True,
    )
    assert result.holdout_targets_unused is True
    assert result.bundle.holdout_anon_id
    assert result.bundle.skipped_holdout_targets >= 2
    holdout = result.bundle.holdout_anon_id
    for row in result.bundle.contracted_quantities:
        assert row.anon_id != holdout
    for row in result.bundle.executed_quantities:
        assert row.anon_id != holdout
    for row in result.bundle.payment_certificates:
        assert row.anon_id != holdout
    for row in result.bundle.payments:
        assert row.anon_id != holdout
    for row in result.bundle.price_history:
        assert row.anon_id != holdout
    assert set(CANONICAL_TABLES).issubset(result.counts)
    assert (tmp_path / "artifacts" / "etl" / "v3" / "projects.jsonl").is_file()
    assert (tmp_path / "artifacts" / "etl" / "v3" / "projects.parquet").is_file()
    locked_rows = [row for row in result.bundle.projects if row.anon_id == holdout]
    assert locked_rows and locked_rows[0].relative_path == ""
    holdout_rooms = [row for row in result.bundle.rooms if row.anon_id == holdout]
    assert holdout_rooms, "holdout room schedules are not target contents"
    issues_path = tmp_path / "artifacts" / "etl" / "v3" / "validation-issues.json"
    payload = json.loads(issues_path.read_text(encoding="utf-8"))
    assert payload["holdout_targets_unused"] is True
    assert holdout not in payload["fold_fitted_projects"]
    assert payload["blocked_reads"] == []


def test_project_scope_not_allocated_to_rooms(tmp_path: Path) -> None:
    result = run_etl(
        data_root=tmp_path / "data",
        artifact_root=tmp_path / "artifacts",
        synthetic=True,
    )
    contracted = result.bundle.contracted_quantities
    scoped = [row for row in contracted if row.allocation == "project_scope"]
    assert scoped
    assert all(row.room_id is None for row in scoped)
    room_lines = [row for row in contracted if row.allocation == "room"]
    assert room_lines
    assert all(row.room_id for row in room_lines)
    before = list(contracted)
    allocate_project_scope_to_rooms(result.bundle)
    assert result.bundle.contracted_quantities == before


def test_presence_and_spec_separation(tmp_path: Path) -> None:
    result = run_etl(
        data_root=tmp_path / "data",
        artifact_root=tmp_path / "artifacts",
        synthetic=True,
    )
    presences = {row.quantity.presence for row in result.bundle.contracted_quantities}
    assert Presence.MISSING in presences
    assert Presence.ZERO in presences
    assert Presence.NOT_APPLICABLE in presences
    assert Presence.UNKNOWN in presences
    keys = {row.catalog_key for row in result.bundle.boq_catalog}
    ceramic = [key for key in keys if key.startswith("ceramic_tile|")]
    porcelain = [key for key in keys if key.startswith("porcelain_tile|")]
    assert any("60x60" in key for key in ceramic)
    assert any("30x30" in key for key in ceramic)
    assert porcelain
    assert not (set(ceramic) & set(porcelain))


def test_source_refs_preserved(tmp_path: Path) -> None:
    result = run_etl(
        data_root=tmp_path / "data",
        artifact_root=tmp_path / "artifacts",
        synthetic=True,
    )
    sample = result.bundle.contracted_quantities[0]
    assert sample.source.worksheet
    assert sample.source.cell
    assert sample.source.original_name.endswith(".xlsx")
    assert sample.stage == "pre_construction"
    executed = result.bundle.executed_quantities[0]
    assert executed.stage == "post_construction"


def test_cli_etl_synthetic(tmp_path: Path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_DATA_ROOT", str(tmp_path / "data"))
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["etl", "--synthetic"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["holdout_targets_unused"] is True
    assert payload["training"] is False
    assert payload["counts"]["projects"] == 5
