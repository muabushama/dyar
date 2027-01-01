from pathlib import Path

from dyar_ai_engine.audit import identity
from dyar_ai_engine.audit.identity import anonymous_project_id, collect_unsealed_projects
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.mvp.evaluate import development_candidates


def _tree(root: Path) -> Path:
    for name in ("open-a", "open-b", "sealed"):
        folder = root / name
        folder.mkdir(parents=True)
        (folder / "plan-2d.pdf").write_bytes(b"%PDF-synthetic")
        (folder / "certificate.xlsx").write_bytes(b"synthetic")
    return root


def test_sealed_files_are_never_hashed(tmp_path: Path, monkeypatch) -> None:
    tree = _tree(tmp_path / "tree")
    sealed = anonymous_project_id("drive-real", "sealed")
    touched: list[Path] = []
    real_hash = identity.sha256_file

    def spy(path: Path) -> str:
        touched.append(path)
        return real_hash(path)

    monkeypatch.setattr(identity, "sha256_file", spy)
    records = collect_unsealed_projects(tree, dataset_id="drive-real", sealed_ids={sealed})
    assert {record.relative_path for record in records} == {"open-a", "open-b"}
    assert touched
    assert not any("sealed" in path.parts for path in touched)


def test_development_candidates_skip_sealed_before_reading(tmp_path: Path, monkeypatch) -> None:
    _tree(dataset_tree_root(tmp_path, "folder"))
    sealed = anonymous_project_id("drive-real", "sealed")
    monkeypatch.setattr(
        identity, "sha256_file", lambda path: "x" if "sealed" not in path.parts else 1 / 0
    )
    found = development_candidates(tmp_path, "folder", sealed)
    assert [record.relative_path for record in found] == ["open-a", "open-b"]
