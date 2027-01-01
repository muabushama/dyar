"""Environment configuration. Secrets stay in env; placeholders stay empty."""

from __future__ import annotations

import os
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.constants import (
    DEFAULT_DRIVE_PAGE_SIZE,
    DEFAULT_MAX_FILE_BYTES,
    DEVICE_DEFAULT,
    DOCUMENTED_DRIVE_FOLDER_ID,
    DRIVE_PAGE_SIZE_CAP,
    PHASE,
)

PLACEHOLDER_KEYS = (
    "DYAR_DRIVE_FOLDER_ID",
    "GOOGLE_SERVICE_ACCOUNT_JSON",
    "DYAR_DATA_ROOT",
    "DYAR_ARTIFACT_ROOT",
    "DYAR_MAX_FILE_BYTES",
    "DYAR_ALLOW_GDOWN_PUBLIC",
    "DYAR_GDOWN_PUBLIC_FOLDER_ID",
    "DYAR_VLM_HOME",
)


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phase: str = PHASE
    device: str = DEVICE_DEFAULT
    drive_folder_id: str = ""
    google_service_account_json: str = ""
    data_root: str = ""
    artifact_root: str = ""
    pdf_backend: str = "pypdf"
    accept_pymupdf_agpl: bool = False
    documented_drive_folder_id: str = Field(default=DOCUMENTED_DRIVE_FOLDER_ID)
    max_file_bytes: int = DEFAULT_MAX_FILE_BYTES
    drive_page_size: int = DEFAULT_DRIVE_PAGE_SIZE
    allow_gdown_public: bool = False
    gdown_public_folder_id: str = ""

    @property
    def data_root_path(self) -> Path | None:
        return Path(self.data_root) if self.data_root else None

    @property
    def artifact_root_path(self) -> Path | None:
        return Path(self.artifact_root) if self.artifact_root else None

    def drive_configured(self) -> bool:
        return bool(
            self.drive_folder_id
            and self.google_service_account_json
            and self.data_root
            and self.artifact_root
        )


def load_settings(environ: dict[str, str] | None = None) -> Settings:
    env = environ if environ is not None else dict(os.environ)
    return Settings(
        device=env.get("DYAR_DEVICE", DEVICE_DEFAULT),
        drive_folder_id=env.get("DYAR_DRIVE_FOLDER_ID", "").strip(),
        google_service_account_json=env.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip(),
        data_root=env.get("DYAR_DATA_ROOT", "").strip(),
        artifact_root=env.get("DYAR_ARTIFACT_ROOT", "").strip(),
        pdf_backend=env.get("DYAR_PDF_BACKEND", "pypdf").strip() or "pypdf",
        accept_pymupdf_agpl=env.get("DYAR_ACCEPT_PYMUPDF_AGPL", "") == "1",
        max_file_bytes=_parse_bounded_int(
            env.get("DYAR_MAX_FILE_BYTES", ""),
            default=DEFAULT_MAX_FILE_BYTES,
            minimum=1,
            maximum=4 * 1024 * 1024 * 1024,
        ),
        drive_page_size=_parse_bounded_int(
            env.get("DYAR_DRIVE_PAGE_SIZE", ""),
            default=DEFAULT_DRIVE_PAGE_SIZE,
            minimum=1,
            maximum=DRIVE_PAGE_SIZE_CAP,
        ),
        allow_gdown_public=env.get("DYAR_ALLOW_GDOWN_PUBLIC", "") == "1",
        gdown_public_folder_id=env.get("DYAR_GDOWN_PUBLIC_FOLDER_ID", "").strip(),
    )


def parse_env_example(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value
    return values


def _parse_bounded_int(raw: str, *, default: int, minimum: int, maximum: int) -> int:
    if not raw or not raw.strip():
        return default
    try:
        value = int(raw.strip(), 10)
    except ValueError:
        return default
    return max(minimum, min(maximum, value))
