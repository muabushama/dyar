"""Discover + validated download. Stops before Google if credentials are missing."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from dyar_ai_engine.config import Settings
from dyar_ai_engine.drive.auth import require_ingest_settings
from dyar_ai_engine.drive.client import GoogleDriveClient
from dyar_ai_engine.drive.discovery import DiscoveryResult, discover_dataset
from dyar_ai_engine.drive.download import download_entry
from dyar_ai_engine.drive.errors import (
    DriveChecksumMismatchError,
    DriveError,
    DriveIncompleteDownloadError,
    DrivePathTraversalError,
    DrivePermissionDeniedError,
    DriveValidationError,
)
from dyar_ai_engine.drive.ids import assert_drive_id
from dyar_ai_engine.drive.manifest import build_manifest, write_manifest
from dyar_ai_engine.drive.sealed import (
    HoldoutLockError,
    SealedDriveClient,
    finish_sealed_sync,
    locked_development_ids,
    resolve_locked_id,
)
from dyar_ai_engine.drive.types import DriveClient, EntryStatus, TreeEntry
from dyar_ai_engine.schema.manifest import DatasetManifest


@dataclass
class SyncResult:
    discovery: DiscoveryResult
    manifest: DatasetManifest
    manifest_paths: dict[str, str]
    failed: bool

    @property
    def counts(self) -> dict[str, int]:
        return self.manifest.counts.model_dump()


def dataset_tree_root(data_root: Path, folder_id: str) -> Path:
    return data_root / "drive" / folder_id / "tree"


def run_discovery(
    settings: Settings,
    *,
    client: DriveClient | None = None,
) -> DiscoveryResult:
    require_ingest_settings(settings)
    folder_id = assert_drive_id(settings.drive_folder_id, label="folder id")
    drive = client or GoogleDriveClient.from_settings_json(settings.google_service_account_json)
    return discover_dataset(drive, folder_id, page_size=settings.drive_page_size)


def sync_dataset(
    settings: Settings,
    *,
    client: DriveClient | None = None,
    download: bool = True,
    development_only: bool = False,
    locked_id: str | None = None,
) -> SyncResult:
    """Once the locked project is known, every sync leaves it out, whatever the other flags say."""
    require_ingest_settings(settings)
    folder_id = assert_drive_id(settings.drive_folder_id, label="folder id")
    data_root = Path(settings.data_root)
    artifact_root = Path(settings.artifact_root)
    data_root.mkdir(parents=True, exist_ok=True)
    artifact_root.mkdir(parents=True, exist_ok=True)
    locked = resolve_locked_id(artifact_root, locked_id)
    if development_only and locked is None:
        raise HoldoutLockError(
            "no locked project is known; pass --locked-id or install the holdout lock file"
        )
    drive = client or GoogleDriveClient.from_settings_json(settings.google_service_account_json)
    sealed = None
    if locked is not None:
        drive = sealed = SealedDriveClient(
            drive,
            root_id=folder_id,
            locked_id=locked,
            development_ids=locked_development_ids(artifact_root),
        )
    discovery = discover_dataset(drive, folder_id, page_size=settings.drive_page_size)
    extra_errors: list[str] = []
    tree_root = dataset_tree_root(data_root, folder_id)
    if sealed is not None:
        finish_sealed_sync(sealed, tree_root=tree_root, artifact_root=artifact_root)
    if download:
        extra_errors.extend(
            _download_entries(
                drive,
                discovery.entries,
                tree_root=tree_root,
                max_file_bytes=settings.max_file_bytes,
            )
        )
    notes = []
    if not download:
        notes.append("discovery only; files were not downloaded")
    if sealed is not None:
        notes.append("locked project excluded; its contents were not listed or downloaded")
    notes.append("Drive originals were not written or overwritten")
    notes.append("File contents are not included in this manifest")
    manifest = build_manifest(
        result=discovery,
        data_root=data_root,
        artifact_root=artifact_root,
        folder_id=folder_id,
        extra_errors=extra_errors,
        notes=notes,
    )
    paths = write_manifest(manifest, artifact_root)
    failed = bool(extra_errors) or any(
        entry.status is EntryStatus.FAILED for entry in discovery.entries
    )
    return SyncResult(
        discovery=discovery,
        manifest=manifest,
        manifest_paths=paths,
        failed=failed,
    )


def _download_entries(
    drive: DriveClient,
    entries: list[TreeEntry],
    *,
    tree_root: Path,
    max_file_bytes: int,
) -> list[str]:
    extra_errors: list[str] = []
    for entry in entries:
        try:
            download_entry(
                drive,
                entry,
                data_root=tree_root,
                max_file_bytes=max_file_bytes,
            )
        except DrivePermissionDeniedError:
            entry.status = EntryStatus.FAILED
            entry.reasons.append("permission denied; not bypassed")
            extra_errors.append(f"permission denied for {entry.file_id}")
            raise
        except (
            DriveIncompleteDownloadError,
            DriveChecksumMismatchError,
            DriveValidationError,
            DrivePathTraversalError,
            DriveError,
        ) as exc:
            entry.status = EntryStatus.FAILED
            entry.reasons.append(type(exc).__name__)
            extra_errors.append(f"{type(exc).__name__} for {entry.file_id}")
    return extra_errors
