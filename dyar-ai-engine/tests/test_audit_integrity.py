from datetime import UTC, datetime
from pathlib import Path

from dyar_ai_engine.audit.integrity import verify_manifest
from dyar_ai_engine.drive.checksums import sha256_file
from dyar_ai_engine.schema.manifest import (
    DatasetManifest,
    ManifestCounts,
    ManifestEntry,
    ManifestRoots,
    ManifestSource,
)


def test_integrity_detects_tamper(tmp_path: Path) -> None:
    folder_id = "folderRootId01"
    tree = tmp_path / "data" / "drive" / folder_id / "tree" / "P"
    tree.mkdir(parents=True)
    path = tree / "plan.pdf"
    path.write_bytes(b"%PDF-1.4\nSYNTH\n%%EOF\n")
    digest = sha256_file(path)
    manifest = DatasetManifest(
        created_at=datetime.now(tz=UTC),
        source=ManifestSource(
            provider="google_drive",
            folder_id=folder_id,
            mode="readonly_service_account",
            oauth_scope="https://www.googleapis.com/auth/drive.readonly",
        ),
        roots=ManifestRoots(data_root=str(tmp_path / "data"), artifact_root=str(tmp_path / "art")),
        counts=ManifestCounts(files=1, downloadable=1, downloaded=1),
        entries=[
            ManifestEntry(
                file_id="fileAAAA1111",
                name="plan.pdf",
                relative_path="P/plan.pdf",
                mime_type="application/pdf",
                kind="primary_pdf",
                status="downloaded",
                local_sha256=digest,
                local_bytes=path.stat().st_size,
                downloadable=True,
            )
        ],
    )
    ok = verify_manifest(manifest, data_root=tmp_path / "data")
    assert ok.matched == 1
    path.write_bytes(b"%PDF-1.4\nTAMPER\n%%EOF\n")
    bad = verify_manifest(manifest, data_root=tmp_path / "data")
    assert bad.mismatched == 1
