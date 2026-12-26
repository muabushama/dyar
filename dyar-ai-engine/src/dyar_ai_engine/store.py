"""Local SQLite artifact index. Data files themselves stay outside git."""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS artifact_index (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    path TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""


def connect(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(str(db_path))
    connection.execute("PRAGMA foreign_keys = ON")
    connection.executescript(SCHEMA)
    return connection


def record_artifact(connection: sqlite3.Connection, artifact_id: str, kind: str, path: str) -> None:
    connection.execute(
        "INSERT INTO artifact_index (id, kind, path, created_at) VALUES (?, ?, ?, ?)",
        (artifact_id, kind, path, datetime.now(tz=UTC).isoformat()),
    )
    connection.commit()


def list_artifacts(connection: sqlite3.Connection) -> list[tuple[str, str, str, str]]:
    rows = connection.execute(
        "SELECT id, kind, path, created_at FROM artifact_index ORDER BY created_at"
    ).fetchall()
    return [(str(r[0]), str(r[1]), str(r[2]), str(r[3])) for r in rows]
