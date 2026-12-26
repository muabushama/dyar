"""Write versioned manifests under DYAR_ARTIFACT_ROOT."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from dyar_ai_engine.constants import DRIVE_READONLY_SCOPE, MANIFEST_SCHEMA_VERSION, PHASE
from dyar_ai_engine.drive.discovery import DiscoveryResult
from dyar_ai_engine.drive.types import EntryStatus, FileKind, TreeEntry
from dyar_ai_engine.schema.manifest import (
    DatasetManifest,
    ManifestCounts,
    ManifestEntry,
    ManifestRoots,
    ManifestSource,
)

LATEST_NAME = "dataset-manifest-latest.json"


def build_manifest(
    *,
    result: DiscoveryResult,
    data_root: Path,
    artifact_root: Path,
    folder_id: str,
    provider: str = "google_drive",
    mode: str = "readonly_service_account",
    extra_errors: list[str] | None = None,
    notes: list[str] | None = None,
) -> DatasetManifest:
    counts = result.counts
    downloaded = sum(1 for e in result.entries if e.status is EntryStatus.DOWNLOADED)
    resumed = sum(1 for e in result.entries if e.status is EntryStatus.RESUMED)
    recorded = sum(
        1 for e in result.entries if e.status is EntryStatus.RECORDED_NOT_DOWNLOADED
    )
    failed = sum(1 for e in result.entries if e.status is EntryStatus.FAILED)
    return DatasetManifest(
        schema_version=MANIFEST_SCHEMA_VERSION,
        phase=PHASE,
        created_at=datetime.now(tz=UTC),
        source=ManifestSource(
            provider=provider,  # type: ignore[arg-type]
            folder_id=folder_id,
            mode=mode,  # type: ignore[arg-type]
            oauth_scope=DRIVE_READONLY_SCOPE if provider == "google_drive" else None,
        ),
        roots=ManifestRoots(
            data_root=str(data_root),
            artifact_root=str(artifact_root),
        ),
        counts=ManifestCounts(
            folders=counts["folders"],
            files=counts["files"],
            downloadable=counts["downloadable"],
            downloaded=downloaded,
            resumed=resumed,
            recorded_other=recorded,
            failed=failed,
            name_collisions=counts["name_collisions"],
            duplicate_ids=counts["duplicate_ids"],
            project_folders=counts["project_folders"],
        ),
        entries=[_entry(item) for item in result.entries],
        errors=[*result.errors, *(extra_errors or ())],
        notes=list(notes or ()),
    )


def write_manifest(manifest: DatasetManifest, artifact_root: Path) -> dict[str, str]:
    directory = artifact_root / "manifests"
    directory.mkdir(parents=True, exist_ok=True)
    stamp = manifest.created_at.strftime("%Y%m%dT%H%M%SZ")
    versioned = directory / f"dataset-manifest-v{MANIFEST_SCHEMA_VERSION}-{stamp}.json"
    latest = directory / LATEST_NAME
    payload = manifest.model_dump(mode="json")
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    versioned.write_text(text, encoding="utf-8")
    latest.write_text(text, encoding="utf-8")
    return {"versioned": str(versioned), "latest": str(latest)}


def _entry(item: TreeEntry) -> ManifestEntry:
    return ManifestEntry(
        file_id=item.file_id,
        name=item.name,
        relative_path=item.relative_path,
        mime_type=item.mime_type,
        kind=str(item.kind),
        status=str(item.status),
        size=item.size,
        md5_checksum=item.md5_checksum,
        sha256_checksum=item.sha256_checksum,
        local_sha256=item.local_sha256,
        local_bytes=item.local_bytes,
        parent_id=item.parent_id,
        name_collision=item.name_collision,
        duplicate_id=item.duplicate_id,
        downloadable=item.downloadable,
        reasons=list(item.reasons),
    )


def sanitized_counts(manifest: DatasetManifest) -> dict[str, int]:
    return manifest.counts.model_dump()


def project_folder_names(result: DiscoveryResult) -> list[str]:
    return [entry.name for entry in result.project_folders if entry.kind is FileKind.FOLDER]
