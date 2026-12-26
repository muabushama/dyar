import hashlib
import json
import logging

import pytest

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.drive.checksums import sha256_bytes
from dyar_ai_engine.drive.errors import DriveCredentialsMissingError, DrivePermissionDeniedError
from dyar_ai_engine.drive.memory import MemoryDriveClient
from dyar_ai_engine.drive.memory import memory_meta as meta
from dyar_ai_engine.drive.sync import sync_dataset
from dyar_ai_engine.drive.types import EntryStatus
from dyar_ai_engine.schema.manifest import DatasetManifest

FOLDER = "application/vnd.google-apps.folder"
PDF = "application/pdf"
TXT = "text/plain"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

ROOT = "folderRootId01"
FAKE_SA = json.dumps(
    {
        "type": "service_account",
        "client_email": "dyar-ingest@example.iam.gserviceaccount.com",
        "private_key": "-----BEGIN PRIVATE KEY-----\nMIIEFAKE\n-----END PRIVATE KEY-----\n",
        "token_uri": "https://oauth2.googleapis.com/token",
    }
)


def _settings(tmp_path, **extra: str):
    env = {
        "GOOGLE_SERVICE_ACCOUNT_JSON": FAKE_SA,
        "DYAR_DRIVE_FOLDER_ID": ROOT,
        "DYAR_DATA_ROOT": str(tmp_path / "data"),
        "DYAR_ARTIFACT_ROOT": str(tmp_path / "artifacts"),
        **extra,
    }
    return load_settings(env)


def _pdf(tag: bytes = b"plan") -> bytes:
    return b"%PDF-1.4\n" + tag + b"\n%%EOF\n"


def _client() -> MemoryDriveClient:
    client = MemoryDriveClient()
    client.add(meta(ROOT, "root", FOLDER))
    client.add(meta("projSync01aa", "Villa-A", FOLDER, parent=ROOT))
    pdf = _pdf(b"CONFIDENTIAL_PRICE_99999")
    xlsx = b"PK\x03\x04SYNTHETIC_XLSX"
    txt = b"SYNTHETIC project info"
    client.add(
        meta(
            "pdfSync001aa",
            "plan.pdf",
            PDF,
            parent="projSync01aa",
            sha256=sha256_bytes(pdf),
            md5=hashlib.md5(pdf, usedforsecurity=False).hexdigest(),
        ),
        pdf,
    )
    client.add(meta("xlsxSync01aa", "BOQ.xlsx", XLSX, parent="projSync01aa"), xlsx)
    client.add(meta("txtSync001aa", "info.txt", TXT, parent="projSync01aa"), txt)
    return client


def test_sync_downloads_validates_and_writes_manifest(tmp_path, caplog) -> None:
    caplog.set_level(logging.DEBUG)
    client = _client()
    result = sync_dataset(_settings(tmp_path), client=client, download=True)
    assert result.failed is False
    assert result.counts["downloaded"] == 3
    manifest = DatasetManifest.model_validate(result.manifest.model_dump())
    assert manifest.schema_version == "1.0.0"
    tree = tmp_path / "data" / "drive" / ROOT / "tree"
    assert (tree / "Villa-A" / "plan.pdf").is_file()
    assert (tree / "Villa-A" / "BOQ.xlsx").is_file()
    latest = tmp_path / "artifacts" / "manifests" / "dataset-manifest-latest.json"
    assert latest.is_file()
    dumped = latest.read_text(encoding="utf-8")
    assert "CONFIDENTIAL_PRICE_99999" not in dumped
    assert "CONFIDENTIAL_PRICE_99999" not in caplog.text
    assert "BEGIN PRIVATE KEY" not in dumped


def test_resume_skips_verified_file(tmp_path) -> None:
    client = _client()
    settings = _settings(tmp_path)
    first = sync_dataset(settings, client=client, download=True)
    assert first.counts["downloaded"] == 3
    second = sync_dataset(settings, client=client, download=True)
    assert second.counts["resumed"] == 3
    assert second.counts["downloaded"] == 0


def test_incomplete_download_is_not_silent(tmp_path) -> None:
    client = _client()
    client.truncate["pdfSync001aa"] = 4
    result = sync_dataset(_settings(tmp_path), client=client, download=True)
    assert result.failed is True
    failed = [e for e in result.discovery.entries if e.status is EntryStatus.FAILED]
    assert failed
    tree = tmp_path / "data" / "drive" / ROOT / "tree"
    assert not (tree / "Villa-A" / "plan.pdf").exists()


def test_checksum_mismatch_fails(tmp_path) -> None:
    client = _client()
    item = client.files["pdfSync001aa"]
    client.files["pdfSync001aa"] = item.__class__(
        **{**item.__dict__, "sha256_checksum": "ab" * 32}
    )
    result = sync_dataset(_settings(tmp_path), client=client, download=True)
    assert result.failed is True
    assert any(e.status is EntryStatus.FAILED for e in result.discovery.entries)


def test_permission_denied_is_not_bypassed(tmp_path) -> None:
    client = _client()
    client.permission_denied.add("pdfSync001aa")
    with pytest.raises(DrivePermissionDeniedError):
        sync_dataset(_settings(tmp_path), client=client, download=True)


def test_size_limit(tmp_path) -> None:
    client = _client()
    result = sync_dataset(_settings(tmp_path, DYAR_MAX_FILE_BYTES="10"), client=client)
    assert result.failed is True
    assert any("DYAR_MAX_FILE_BYTES" in r for e in result.discovery.entries for r in e.reasons)


def test_missing_credentials_never_calls_client(tmp_path) -> None:
    client = _client()
    settings = load_settings(
        {
            "DYAR_DRIVE_FOLDER_ID": ROOT,
            "DYAR_DATA_ROOT": str(tmp_path / "data"),
            "DYAR_ARTIFACT_ROOT": str(tmp_path / "artifacts"),
        }
    )
    with pytest.raises(DriveCredentialsMissingError):
        sync_dataset(settings, client=client, download=True)
    assert client.list_calls == 0
