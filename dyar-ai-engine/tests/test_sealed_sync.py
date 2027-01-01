"""The locked project must never be listed, downloaded, hashed or opened. Synthetic data only."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from dyar_ai_engine.audit import identity
from dyar_ai_engine.audit.errors import AuditBlockedError
from dyar_ai_engine.audit.identity import anonymous_project_id
from dyar_ai_engine.audit.pipeline import run_audit
from dyar_ai_engine.audit.synthetic import write_synthetic_audit_corpus
from dyar_ai_engine.cli import main
from dyar_ai_engine.config import load_settings
from dyar_ai_engine.drive.memory import MemoryDriveClient
from dyar_ai_engine.drive.memory import memory_meta as meta
from dyar_ai_engine.drive.sealed import HoldoutLockError, SealedDriveClient
from dyar_ai_engine.drive.sync import dataset_tree_root, sync_dataset
from dyar_ai_engine.etl.pipeline import run_etl

FOLDER = "application/vnd.google-apps.folder"
ROOT = "folderRootId01"
ALL_FOLDERS = ("SYNTH-Alpha", "SYNTH-Beta", "SYNTH-Gamma", "SYNTH-Delta", "SYNTH-Epsilon")
LOCKED_FOLDER = "SYNTH-Alpha"
LOCKED_ID = anonymous_project_id("drive-real", LOCKED_FOLDER)
LOCK = {
    "anon_id": LOCKED_ID,
    "development_anon_ids": [
        anonymous_project_id("drive-real", name) for name in ALL_FOLDERS if name != LOCKED_FOLDER
    ],
}
FAKE_SA = json.dumps(
    {
        "type": "service_account",
        "client_email": "dyar-ingest@example.iam.gserviceaccount.com",
        "private_key": "-----BEGIN PRIVATE KEY-----\nMIIEFAKE\n-----END PRIVATE KEY-----\n",
        "token_uri": "https://oauth2.googleapis.com/token",
    }
)


class RecordingClient(MemoryDriveClient):
    def __init__(self) -> None:
        super().__init__()
        self.asked: list[str] = []

    def get_metadata(self, file_id):
        self.asked.append(file_id)
        return super().get_metadata(file_id)

    def list_children(self, folder_id, *, page_token=None, page_size=100):
        self.asked.append(folder_id)
        return super().list_children(folder_id, page_token=page_token, page_size=page_size)

    def download_to(self, file_id, dest):
        self.asked.append(file_id)
        return super().download_to(file_id, dest)


def _client() -> RecordingClient:
    client = RecordingClient()
    client.add(meta(ROOT, "root", FOLDER))
    for index, name in enumerate((LOCKED_FOLDER, "SYNTH-Beta")):
        folder = f"project{index:04d}aa"
        client.add(meta(folder, name, FOLDER, parent=ROOT))
        client.add(
            meta(f"planfile{index:03d}aa", "plan-2d.pdf", "application/pdf", parent=folder),
            b"%PDF-1.4\nSYNTHETIC\n%%EOF\n",
        )
    return client


def _settings(tmp_path: Path):
    return load_settings(
        {
            "GOOGLE_SERVICE_ACCOUNT_JSON": FAKE_SA,
            "DYAR_DRIVE_FOLDER_ID": ROOT,
            "DYAR_DATA_ROOT": str(tmp_path / "data"),
            "DYAR_ARTIFACT_ROOT": str(tmp_path / "artifacts"),
        }
    )


def _lock_path(tmp_path: Path) -> Path:
    return tmp_path / "artifacts" / "audit" / "holdout-lock.json"


def _write_lock(tmp_path: Path, payload: object) -> bytes:
    path = _lock_path(tmp_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path.read_bytes()


def test_development_sync_refuses_without_a_locked_id(tmp_path: Path) -> None:
    client = _client()
    with pytest.raises(HoldoutLockError, match="no locked project"):
        sync_dataset(_settings(tmp_path), client=client, development_only=True)
    assert client.asked == []
    assert not _lock_path(tmp_path).exists()


def test_cli_download_refuses_without_a_locked_id(tmp_path: Path, monkeypatch) -> None:
    for name in ("GOOGLE_SERVICE_ACCOUNT_JSON", "DYAR_DRIVE_FOLDER_ID"):
        monkeypatch.setenv(name, {"DYAR_DRIVE_FOLDER_ID": ROOT}.get(name, FAKE_SA))
    monkeypatch.setenv("DYAR_DATA_ROOT", str(tmp_path / "data"))
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["sync"]) == 5
    assert main(["sync", "--development-only"]) == 5
    assert main(["ingest", "--drive"]) == 5


def test_sealed_sync_never_asks_about_the_locked_folder(tmp_path: Path) -> None:
    client = _client()
    result = sync_dataset(
        _settings(tmp_path), client=client, development_only=True, locked_id=LOCKED_ID
    )
    assert result.failed is False
    assert not {"project0000aa", "planfile000aa"} & set(client.asked)
    assert {"project0001aa", "planfile001aa"} <= set(client.asked)
    tree = dataset_tree_root(tmp_path / "data", ROOT)
    assert list((tree / LOCKED_FOLDER).iterdir()) == []
    assert (tree / "SYNTH-Beta" / "plan-2d.pdf").is_file()
    assert LOCKED_FOLDER not in result.manifest.model_dump_json()
    lock = json.loads(_lock_path(tmp_path).read_text(encoding="utf-8"))
    assert lock["anon_id"] == LOCKED_ID
    assert lock["development_anon_ids"] == [anonymous_project_id("drive-real", "SYNTH-Beta")]


def test_an_installed_lock_seals_every_later_sync_and_is_not_rewritten(tmp_path: Path) -> None:
    before = _write_lock(tmp_path, LOCK)
    for kwargs in ({}, {"download": False}, {"development_only": True}):
        client = _client()
        sync_dataset(_settings(tmp_path), client=client, **kwargs)
        assert not {"project0000aa", "planfile000aa"} & set(client.asked)
    assert _lock_path(tmp_path).read_bytes() == before


@pytest.mark.parametrize(
    ("lock", "explicit"),
    [
        (LOCK, "anon-000000000000"),
        ({"anon_id": LOCKED_ID}, None),
        ({**LOCK, "development_anon_ids": []}, None),
        ({"anon_id": ""}, None),
        (["not a lock"], LOCKED_ID),
        (None, "SYNTH-Alpha"),
        (None, "anon-000000000000"),
    ],
)
def test_contradictory_invalid_or_unknown_ids_stop(tmp_path: Path, lock, explicit) -> None:
    if lock is not None:
        before = _write_lock(tmp_path, lock)
    client = _client()
    with pytest.raises(HoldoutLockError):
        sync_dataset(
            _settings(tmp_path), client=client, development_only=True, locked_id=explicit
        )
    assert not any(item.startswith("planfile") for item in client.asked)
    if lock is not None:
        assert _lock_path(tmp_path).read_bytes() == before
    else:
        assert not _lock_path(tmp_path).exists()


def _rename_locked(client: RecordingClient) -> None:
    client.files["project0000aa"] = meta("project0000aa", "SYNTH-Renamed", FOLDER, parent=ROOT)


@pytest.mark.parametrize("with_lock", [True, False])
def test_sync_stops_at_the_root_when_the_locked_folder_was_renamed(
    tmp_path: Path, with_lock: bool
) -> None:
    if with_lock:
        _write_lock(tmp_path, LOCK)
    client = _client()
    _rename_locked(client)
    with pytest.raises(HoldoutLockError):
        sync_dataset(
            _settings(tmp_path), client=client, development_only=True, locked_id=LOCKED_ID
        )
    assert set(client.asked) == {ROOT}


@pytest.mark.parametrize("keep_locked", [True, False])
@pytest.mark.parametrize("run", [run_audit, run_etl])
def test_audit_and_etl_refuse_a_folder_on_neither_list(
    tmp_path: Path, monkeypatch, run, keep_locked: bool
) -> None:
    tree = write_synthetic_audit_corpus(tmp_path / "tree")
    (tree / LOCKED_FOLDER).rename(tree / "SYNTH-Renamed")
    if keep_locked:
        (tree / LOCKED_FOLDER).mkdir()
    before = _write_lock(tmp_path, LOCK)
    monkeypatch.setattr(identity, "collect_project", pytest.fail)
    with pytest.raises(AuditBlockedError, match="neither list"):
        _audit(tmp_path, tree, run)
    assert _lock_path(tmp_path).read_bytes() == before


def test_sealed_client_refuses_ids_it_never_listed() -> None:
    client = _client()
    sealed = SealedDriveClient(client, root_id=ROOT, locked_id=LOCKED_ID)
    sealed.list_children(ROOT)
    for call in (sealed.get_metadata, sealed.list_children):
        with pytest.raises(HoldoutLockError):
            call("project0000aa")
    with pytest.raises(HoldoutLockError):
        sealed.download_to("planfile000aa", Path("unused"))


def _audit(tmp_path: Path, tree: Path, run=run_audit):
    return run(data_root=tmp_path / "data", artifact_root=tmp_path / "artifacts", tree_root=tree)


@pytest.mark.parametrize("run", [run_audit, run_etl])
def test_audit_and_etl_stop_when_the_locked_project_is_missing(tmp_path: Path, run) -> None:
    import shutil

    tree = write_synthetic_audit_corpus(tmp_path / "tree")
    shutil.rmtree(tree / LOCKED_FOLDER)
    before = _write_lock(tmp_path, LOCK)
    with pytest.raises(AuditBlockedError, match="missing"):
        _audit(tmp_path, tree, run)
    assert _lock_path(tmp_path).read_bytes() == before


def test_audit_never_chooses_a_holdout_for_real_data(tmp_path: Path) -> None:
    tree = write_synthetic_audit_corpus(tmp_path / "tree")
    with pytest.raises(AuditBlockedError, match="never chosen"):
        _audit(tmp_path, tree)
    assert not _lock_path(tmp_path).exists()


def test_audit_and_etl_never_touch_locked_files_left_on_disk(tmp_path: Path, monkeypatch) -> None:
    """Earlier syncs left the locked project's PDFs on some machines."""
    tree = write_synthetic_audit_corpus(tmp_path / "tree")
    before = _write_lock(tmp_path, LOCK)
    locked = tree / LOCKED_FOLDER
    touched: list[str] = []
    real_collect = identity.collect_project

    def collect(tree_root, folder, **kwargs):
        touched.append(folder.name)
        return real_collect(tree_root, folder, **kwargs)

    monkeypatch.setattr(identity, "collect_project", collect)
    # Any open of a locked file now fails loudly, whoever asks.
    for path in sorted(locked.rglob("*"), reverse=True):
        path.chmod(0o000)
    locked.chmod(0o000)
    try:
        result = _audit(tmp_path, tree, run_etl)
    finally:
        locked.chmod(0o755)
        for path in locked.rglob("*"):
            path.chmod(0o755 if path.is_dir() else 0o644)
    assert LOCKED_FOLDER not in touched and "SYNTH-Beta" in touched
    assert _lock_path(tmp_path).read_bytes() == before
    tables = result.bundle
    for rows in (
        tables.documents,
        tables.drawing_pages,
        tables.contracted_quantities,
        tables.price_history,
        tables.payment_certificates,
    ):
        assert all(row.anon_id != LOCKED_ID for row in rows)
    assert [row.split for row in tables.projects if row.anon_id == LOCKED_ID] == ["holdout"]


def test_old_manifest_entries_for_the_locked_project_are_not_hashed(
    tmp_path: Path, monkeypatch
) -> None:
    from dyar_ai_engine.audit import integrity

    settings = _settings(tmp_path)
    sync_dataset(settings, client=_client(), download=True)
    _write_lock(tmp_path, LOCK)
    hashed: list[Path] = []
    real = integrity.sha256_file
    monkeypatch.setattr(integrity, "sha256_file", lambda path: hashed.append(path) or real(path))
    _audit(tmp_path, dataset_tree_root(tmp_path / "data", ROOT))
    assert hashed and not any(LOCKED_FOLDER in path.parts for path in hashed)
