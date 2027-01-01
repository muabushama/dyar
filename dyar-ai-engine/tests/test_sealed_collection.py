"""The locked project is excluded by folder-name id before any file in it is touched."""

import json
import sys
from pathlib import Path

import pytest

from dyar_ai_engine.audit.identity import anonymous_project_id
from dyar_ai_engine.drive.sync import dataset_tree_root
from dyar_ai_engine.external.evaluate import run_external_experiment
from dyar_ai_engine.mvp.development import HoldoutLockError, require_holdout_id
from dyar_ai_engine.mvp.evaluate import development_candidates, run_lopo
from dyar_ai_engine.mvp.experiment import run_experiment
from dyar_ai_engine.mvp.vision_compare import development_decks, run_comparison, run_inference
from dyar_ai_engine.mvp.vision_pilot import run_vision_pilot

FOLDER = "synthetic-folder"
SEALED = "sealed-project"
SEALED_ID = anonymous_project_id("drive-real", SEALED)

_watch: dict[str, object] = {"root": None, "touched": []}


def _audit_hook(event: str, args: tuple) -> None:
    root = _watch["root"]
    if root and event in {"open", "os.scandir", "os.listdir"} and args:
        target = args[0]
        if isinstance(target, str | bytes | Path) and str(root) in str(target):
            _watch["touched"].append((event, str(target)))  # type: ignore[union-attr]


sys.addaudithook(_audit_hook)


@pytest.fixture
def roots(tmp_path: Path):
    tree = dataset_tree_root(tmp_path / "data", FOLDER)
    for name in ("open-a", "open-b", SEALED):
        (tree / name).mkdir(parents=True)
        (tree / name / "plan-2d.pdf").write_bytes(b"%PDF-synthetic")
        (tree / name / "certificate.xlsx").write_bytes(b"synthetic")
    artifacts = tmp_path / "artifacts"
    (artifacts / "audit").mkdir(parents=True)
    _watch["touched"] = []
    _watch["root"] = tree / SEALED
    yield {"data_root": tmp_path / "data", "artifact_root": artifacts, "drive_folder_id": FOLDER}
    _watch["root"] = None


def _lock(artifacts: Path, payload: object) -> None:
    (artifacts / "audit" / "holdout-lock.json").write_text(json.dumps(payload), encoding="utf-8")


def _entry_points(tmp_path: Path):
    return {
        "mvp-evaluate": run_lopo,
        "mvp-experiment": run_experiment,
        "vision-pilot": run_vision_pilot,
        "vision-decks": development_decks,
        "vision-compare": run_comparison,
        "vision-semantic": lambda **kw: run_inference(**kw, pilot=True),
        "external-evaluate": lambda **kw: run_external_experiment(
            **kw, external_root=tmp_path / "external"
        ),
    }


def test_watch_sees_a_read_of_the_sealed_folder(roots) -> None:
    """Guards the guard: the tests below are worthless if the hook misses a read."""
    (_watch["root"] / "plan-2d.pdf").read_bytes()  # type: ignore[operator]
    assert _watch["touched"]


def test_candidates_never_touch_the_sealed_folder(roots) -> None:
    found = development_candidates(roots["data_root"], FOLDER, SEALED_ID)
    assert [record.relative_path for record in found] == ["open-a", "open-b"]
    assert _watch["touched"] == []


@pytest.mark.parametrize("name", list(_entry_points(Path())))
def test_entry_points_never_touch_the_sealed_folder(name: str, roots, tmp_path: Path) -> None:
    _lock(roots["artifact_root"], {"anon_id": SEALED_ID})
    try:
        _entry_points(tmp_path)[name](**roots)
    except HoldoutLockError:
        pytest.fail("a valid lock must be accepted")
    except Exception:
        pass  # The synthetic tree has no usable ETL or PDFs; only file access matters here.
    assert _watch["touched"] == []


@pytest.mark.parametrize("name", list(_entry_points(Path())))
@pytest.mark.parametrize("payload", [None, {}, {"anon_id": ""}])
def test_entry_points_fail_without_a_usable_lock(name, payload, roots, tmp_path: Path) -> None:
    if payload is not None:
        _lock(roots["artifact_root"], payload)
    with pytest.raises(HoldoutLockError):
        _entry_points(tmp_path)[name](**roots)
    assert _watch["touched"] == []


def test_missing_id_is_refused(roots) -> None:
    with pytest.raises(HoldoutLockError):
        development_candidates(roots["data_root"], FOLDER, None)
    with pytest.raises(HoldoutLockError):
        require_holdout_id(roots["artifact_root"])
