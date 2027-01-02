"""Corrected rows go to etl/v3. The documented etl/v1 and etl/v2 tables are never overwritten."""

import json
from pathlib import Path

import pytest

from dyar_ai_engine.etl.io import EtlLabelError, _write_version
from dyar_ai_engine.etl.pipeline import run_etl
from dyar_ai_engine.etl.tables import CanonicalBundle

POLICY = "DYAR_ETL_REPEATED_HEADERS"


@pytest.fixture(autouse=True)
def _no_ambient_policy(monkeypatch) -> None:
    monkeypatch.delenv(POLICY, raising=False)


def _run(root: Path):
    return run_etl(data_root=root / "data", artifact_root=root / "artifacts", synthetic=True)


def _files(root: Path) -> dict[str, bytes]:
    return {str(p.relative_to(root)): p.read_bytes() for p in root.rglob("*") if p.is_file()}


def test_normal_etl_leaves_the_legacy_tables_alone(tmp_path, monkeypatch) -> None:
    etl = tmp_path / "artifacts" / "etl"
    monkeypatch.setenv(POLICY, "last")
    _run(tmp_path)
    assert {path.name for path in etl.iterdir()} == {"v1", "v2"}
    summary = json.loads((etl / "v2" / "etl-summary.json").read_text(encoding="utf-8"))
    assert summary["repeated_headers"] == "last"
    before = {**_files(etl), **_files(tmp_path / "artifacts" / "mvp")}

    monkeypatch.delenv(POLICY)
    written = _run(tmp_path).written
    after = {**_files(etl), **_files(tmp_path / "artifacts" / "mvp")}
    assert {name: after[name] for name in before} == before
    assert {name.split("/")[0] for name in after.keys() - before.keys()} == {"v3"}
    assert not [name for name in written if name.startswith(("v1/", "v2/"))]


@pytest.mark.parametrize(
    ("policy", "label"),
    [("settled", "v1"), ("settled", "v2"), (None, "v2"), ("last", "v3"), (None, "v3")],
)
def test_rows_are_refused_under_the_wrong_label(tmp_path, policy, label) -> None:
    with pytest.raises(EtlLabelError, match="refusing to write"):
        _write_version(CanonicalBundle(repeated_headers=policy), tmp_path / label)
    assert not (tmp_path / label).exists()


def test_the_label_follows_the_rows_not_the_environment(tmp_path, monkeypatch) -> None:
    bundle = _run(tmp_path).bundle
    monkeypatch.setenv(POLICY, "last")
    with pytest.raises(EtlLabelError):
        _write_version(bundle, tmp_path / "v2")
