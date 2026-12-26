from datetime import UTC, datetime
from pathlib import Path

from dyar_ai_engine.schema.manifest import (
    DatasetManifest,
    ManifestCounts,
    ManifestEntry,
    ManifestRoots,
    ManifestSource,
)


def test_manifest_schema_roundtrip() -> None:
    manifest = DatasetManifest(
        created_at=datetime.now(tz=UTC),
        source=ManifestSource(
            provider="google_drive",
            folder_id="folderRootId01",
            mode="readonly_service_account",
            oauth_scope="https://www.googleapis.com/auth/drive.readonly",
        ),
        roots=ManifestRoots(data_root="/tmp/data", artifact_root="/tmp/art"),
        counts=ManifestCounts(folders=1, files=2, downloadable=2, downloaded=2),
        entries=[
            ManifestEntry(
                file_id="fileAAAA1111",
                name="plan.pdf",
                relative_path="Villa-A/plan.pdf",
                mime_type="application/pdf",
                kind="primary_pdf",
                status="downloaded",
                local_sha256="ab" * 32,
                downloadable=True,
            )
        ],
        notes=["Drive originals were not written or overwritten"],
    )
    dumped = manifest.model_dump(mode="json")
    again = DatasetManifest.model_validate(dumped)
    assert again.counts.downloaded == 2
    assert "price" not in dumped


def test_packaged_json_schema_exists() -> None:
    root = Path(__file__).resolve().parents[1]
    schema = root / "src/dyar_ai_engine/schema/dataset_manifest.schema.json"
    assert schema.is_file()
    assert "dataset-manifest" in schema.read_text(encoding="utf-8")
