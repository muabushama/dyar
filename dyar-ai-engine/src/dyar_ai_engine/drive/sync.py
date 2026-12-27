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
) -> SyncResult:
    require_ingest_settings(settings)
    folder_id = assert_drive_id(settings.drive_folder_id, label="folder id")
    data_root = Path(settings.data_root)
    artifact_root = Path(settings.artifact_root)
    data_root.mkdir(parents=True, exist_ok=True)
    artifact_root.mkdir(parents=True, exist_ok=True)
    drive = client or GoogleDriveClient.from_settings_json(settings.google_service_account_json)
    discovery = discover_dataset(drive, folder_id, page_size=settings.drive_page_size)
    extra_errors: list[str] = []
    tree_root = dataset_tree_root(data_root, folder_id)
    if download:
        holdout_prefixes: set[str] = set()
        first_pass = discovery.entries
        if development_only:
            first_pass = [
                entry
                for entry in discovery.entries
                if Path(entry.relative_path).suffix.lower() not in {".xlsx", ".xlsm", ".xls"}
            ]
        extra_errors.extend(
            _download_entries(
                drive,
                first_pass,
                tree_root=tree_root,
                max_file_bytes=settings.max_file_bytes,
            )
        )
        if development_only:
            holdout_prefixes = _lock_real_holdout(
                discovery=discovery,
                tree_root=tree_root,
                artifact_root=artifact_root,
            )
            target_pass = [
                entry
                for entry in discovery.entries
                if Path(entry.relative_path).suffix.lower() in {".xlsx", ".xlsm", ".xls"}
            ]
            remaining: list[TreeEntry] = []
            for entry in target_pass:
                if not holdout_prefixes or _is_holdout_target_entry(
                    entry.relative_path, holdout_prefixes
                ):
                    entry.status = EntryStatus.RECORDED_NOT_DOWNLOADED
                    entry.reasons.append(
                        "holdout target sealed; not downloaded"
                        if holdout_prefixes
                        else "holdout not locked; target download refused"
                    )
                    entry.downloadable = False
                else:
                    remaining.append(entry)
            extra_errors.extend(
                _download_entries(
                    drive,
                    remaining,
                    tree_root=tree_root,
                    max_file_bytes=settings.max_file_bytes,
                )
            )
    notes = []
    if not download:
        notes.append("discovery only; files were not downloaded")
    if development_only:
        notes.append("development-only download; holdout targets sealed")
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


def _is_holdout_target_entry(relative_path: str, holdout_prefixes: set[str]) -> bool:
    suffix = Path(relative_path).suffix.lower()
    if suffix not in {".xlsx", ".xlsm", ".xls"}:
        return False
    return any(
        relative_path == prefix or relative_path.startswith(prefix + "/")
        for prefix in holdout_prefixes
    )


def _lock_real_holdout(
    *,
    discovery: DiscoveryResult,
    tree_root: Path,
    artifact_root: Path,
) -> set[str]:
    from dyar_ai_engine.audit.duplicates import mark_duplicates
    from dyar_ai_engine.audit.identity import ProjectFile, collect_project, list_project_folders
    from dyar_ai_engine.audit.pdf_roles import refine_pdf_roles
    from dyar_ai_engine.audit.roles import classify_role, guess_mime
    from dyar_ai_engine.audit.split import (
        apply_holdout_lock,
        choose_holdout,
        load_holdout_lock,
        write_holdout_lock,
    )

    records = [
        collect_project(tree_root, folder, dataset_id="drive-real")
        for folder in list_project_folders(tree_root)
    ]
    by_relative = {record.relative_path: record for record in records}
    for entry in discovery.entries:
        suffix = Path(entry.relative_path).suffix.lower()
        if suffix not in {".xlsx", ".xlsm", ".xls"}:
            continue
        project = entry.relative_path.split("/", 1)[0]
        record = by_relative.get(project)
        if record is None:
            continue
        if any(item.relative_path == entry.relative_path for item in record.files):
            continue
        mime = entry.mime_type or guess_mime(entry.relative_path)
        record.files.append(
            ProjectFile(
                relative_path=entry.relative_path,
                path=tree_root / Path(*entry.relative_path.split("/")),
                role=classify_role(entry.relative_path, mime),
                mime_type=mime,
                size=int(entry.size or 0),
                sha256=entry.sha256_checksum or "",
            )
        )
    refine_pdf_roles(records)
    mark_duplicates(records, require_project_info=False)
    existing = load_holdout_lock(artifact_root)
    chosen = None
    if existing and isinstance(existing.get("anon_id"), str):
        chosen = apply_holdout_lock(records, str(existing["anon_id"]))
    if chosen is None:
        chosen = choose_holdout(records)
    if chosen is None:
        return set()
    write_holdout_lock(artifact_root, records, chosen)
    return {chosen.relative_path}
