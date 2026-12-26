"""Exclude holdout target contents from development tools."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from dyar_ai_engine.audit.errors import HoldoutIsolationError
from dyar_ai_engine.audit.identity import ProjectRecord
from dyar_ai_engine.audit.roles import TARGET_ROLES, FileRole, classify_role, guess_mime


class HoldoutGuard:
    def __init__(self, records: list[ProjectRecord]) -> None:
        self._holdout_ids = {record.anon_id for record in records if record.holdout}
        self._path_to_anon: dict[Path, str] = {}
        self._path_to_role: dict[Path, FileRole] = {}
        for record in records:
            for item in record.files:
                resolved = item.path.resolve()
                self._path_to_anon[resolved] = record.anon_id
                self._path_to_role[resolved] = item.role
        self.blocked_reads: list[str] = []
        self.allowed_reads: list[str] = []

    def role_for(self, path: Path) -> FileRole:
        resolved = path.resolve()
        if resolved in self._path_to_role:
            return self._path_to_role[resolved]
        return classify_role(path.as_posix(), guess_mime(path.as_posix()))

    def is_holdout_target(self, path: Path) -> bool:
        resolved = path.resolve()
        anon = self._path_to_anon.get(resolved)
        if anon not in self._holdout_ids:
            return False
        return self.role_for(path) in TARGET_ROLES

    def read_bytes(self, path: Path) -> bytes:
        if self.is_holdout_target(path):
            self.blocked_reads.append(str(path))
            raise HoldoutIsolationError(
                "holdout target contents are locked out of development tools"
            )
        self.allowed_reads.append(str(path))
        return path.read_bytes()

    def open_workbook(self, path: Path, opener: Callable[[Path], object]) -> object:
        if self.is_holdout_target(path):
            self.blocked_reads.append(str(path))
            raise HoldoutIsolationError(
                "holdout target contents are locked out of development tools"
            )
        self.allowed_reads.append(str(path))
        return opener(path)
