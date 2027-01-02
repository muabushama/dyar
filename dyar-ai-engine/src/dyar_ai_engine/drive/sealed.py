"""Keep the locked project off this machine.

The locked folder is dropped from the root listing by its anonymous id, so the Drive API is never
asked what is inside it. Only the folder's own name is seen, because the id is derived from it.
"""

from __future__ import annotations

import json
import re
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

from dyar_ai_engine.drive.errors import DriveError, DrivePathTraversalError
from dyar_ai_engine.drive.paths import sanitize_segment
from dyar_ai_engine.drive.types import DriveClient, DriveFileMeta, ListPage

DATASET_ID = "drive-real"
UNKNOWN_FOLDER = (
    "a project folder is on neither list of the holdout lock; it may be the locked project renamed"
)
_ANON_ID = re.compile(r"anon-[0-9a-f]{12}")


class HoldoutLockError(DriveError):
    """The locked project is unknown, contradictory or missing. Never guessed."""


class SealedDriveClient:
    """Drive client that refuses every request about the locked folder."""

    def __init__(
        self,
        inner: DriveClient,
        *,
        root_id: str,
        locked_id: str,
        development_ids: frozenset[str] | None = None,
    ) -> None:
        self._inner = inner
        self._root_id = root_id
        self.locked_id = locked_id
        self._known = development_ids
        self._served: set[str] = {root_id}
        self.sealed_folders: list[str] = []
        self.development_ids: list[str] = []

    def get_metadata(self, file_id: str) -> DriveFileMeta:
        self._check(file_id)
        return self._inner.get_metadata(file_id)

    def list_children(
        self, folder_id: str, *, page_token: str | None = None, page_size: int = 100
    ) -> ListPage:
        self._check(folder_id)
        page = self._inner.list_children(folder_id, page_token=page_token, page_size=page_size)
        kept = page.files
        if folder_id == self._root_id:
            kept = tuple(meta for meta in page.files if not self._is_locked(meta))
            # Raised while still at the root, so nothing below it has been listed yet.
            if page.next_page_token is None and len(self.sealed_folders) != 1:
                raise HoldoutLockError("the locked project was not found in the root listing")
        self._served.update(meta.id for meta in kept)
        return replace(page, files=kept)

    def download_to(self, file_id: str, dest: object) -> int:
        self._check(file_id)
        return self._inner.download_to(file_id, dest)

    def _is_locked(self, meta: DriveFileMeta) -> bool:
        from dyar_ai_engine.audit.identity import anonymous_project_id
        from dyar_ai_engine.audit.roles import NON_PROJECT_FOLDERS

        if not meta.is_folder:
            return False
        try:
            name = sanitize_segment(meta.name)
        except DrivePathTraversalError:
            return False
        anon_id = anonymous_project_id(DATASET_ID, name)
        if anon_id == self.locked_id:
            self.sealed_folders.append(name)
            return True
        if name.strip().lower() in NON_PROJECT_FOLDERS:
            return False
        if self._known is not None and anon_id not in self._known:
            raise HoldoutLockError(UNKNOWN_FOLDER)
        self.development_ids.append(anon_id)
        return False

    def _check(self, file_id: str) -> None:
        # Unlisted ids are refused too: that covers the locked folder and everything inside it.
        if file_id not in self._served:
            raise HoldoutLockError("request refused: this id was not listed by the sealed sync")


def resolve_locked_id(artifact_root: Path, explicit: str | None) -> str | None:
    """Locked id from the lock file or the argument. Contradictions stop the run."""
    from dyar_ai_engine.audit.split import LOCK_NAME, load_holdout_lock

    if explicit and not _ANON_ID.fullmatch(explicit):
        raise HoldoutLockError("locked id must look like anon-<12 hex digits>")
    lock = load_holdout_lock(artifact_root)
    if lock is None and (artifact_root / "audit" / LOCK_NAME).exists():
        raise HoldoutLockError("the holdout lock file is not valid")
    locked = str(lock.get("anon_id") or "") if lock else ""
    if lock and not _ANON_ID.fullmatch(locked):
        raise HoldoutLockError("the holdout lock file has no valid anon_id")
    if explicit and locked and explicit != locked:
        raise HoldoutLockError("the given locked id differs from the installed holdout lock")
    return explicit or locked or None


def locked_development_ids(artifact_root: Path) -> frozenset[str] | None:
    """The development ids in the lock file. None only when there is no lock file yet."""
    from dyar_ai_engine.audit.split import load_holdout_lock

    lock = load_holdout_lock(artifact_root)
    if lock is None:
        return None
    ids = lock.get("development_anon_ids")
    if not isinstance(ids, list) or not ids:
        raise HoldoutLockError("the holdout lock does not list the development projects")
    return frozenset(str(item) for item in ids)


def finish_sealed_sync(client: SealedDriveClient, *, tree_root: Path, artifact_root: Path) -> None:
    """Install the lock if it is new, and leave an empty folder that stands for the project."""
    from dyar_ai_engine.audit.split import LOCK_NAME

    # Files from an earlier unsealed sync are left alone. Audit and ETL no longer read them.
    (tree_root / client.sealed_folders[0]).mkdir(parents=True, exist_ok=True)
    path = artifact_root / "audit" / LOCK_NAME
    if path.exists():
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "anon_id": client.locked_id,
        "locked_at": datetime.now(tz=UTC).isoformat(),
        "basis": "explicit_locked_id",
        "target_values_used": False,
        "development_anon_ids": sorted(client.development_ids),
    }
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
