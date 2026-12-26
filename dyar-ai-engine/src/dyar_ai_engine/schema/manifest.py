"""Versioned private dataset manifest. Stored under DYAR_ARTIFACT_ROOT, not git."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.constants import MANIFEST_SCHEMA_VERSION, PHASE


class ManifestSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: Literal["google_drive", "gdown_public"]
    folder_id: str
    mode: Literal["readonly_service_account", "gdown_public_anonymized"]
    oauth_scope: str | None = None


class ManifestRoots(BaseModel):
    model_config = ConfigDict(extra="forbid")

    data_root: str
    artifact_root: str


class ManifestCounts(BaseModel):
    model_config = ConfigDict(extra="forbid")

    folders: int = 0
    files: int = 0
    downloadable: int = 0
    downloaded: int = 0
    resumed: int = 0
    recorded_other: int = 0
    failed: int = 0
    name_collisions: int = 0
    duplicate_ids: int = 0
    project_folders: int = 0


class ManifestEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_id: str
    name: str
    relative_path: str
    mime_type: str
    kind: str
    status: str
    size: int | None = None
    md5_checksum: str | None = None
    sha256_checksum: str | None = None
    local_sha256: str | None = None
    local_bytes: int | None = None
    parent_id: str | None = None
    name_collision: bool = False
    duplicate_id: bool = False
    downloadable: bool = False
    reasons: list[str] = Field(default_factory=list)


class DatasetManifest(BaseModel):
    """Private inventory of a Drive retrieval. Do not commit the filled file."""

    model_config = ConfigDict(extra="forbid")

    schema_version: str = MANIFEST_SCHEMA_VERSION
    phase: str = PHASE
    created_at: datetime
    source: ManifestSource
    roots: ManifestRoots
    counts: ManifestCounts
    entries: list[ManifestEntry] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
