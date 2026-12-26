"""Environment configuration. Placeholders stay empty; Drive is never fetched."""

from __future__ import annotations

import os
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.constants import DEVICE_DEFAULT, DOCUMENTED_DRIVE_FOLDER_ID, PHASE

PLACEHOLDER_KEYS = (
    "DYAR_DRIVE_FOLDER_ID",
    "GOOGLE_SERVICE_ACCOUNT_JSON",
    "DYAR_DATA_ROOT",
    "DYAR_ARTIFACT_ROOT",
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

    @property
    def data_root_path(self) -> Path | None:
        return Path(self.data_root) if self.data_root else None

    @property
    def artifact_root_path(self) -> Path | None:
        return Path(self.artifact_root) if self.artifact_root else None

    def drive_configured(self) -> bool:
        return bool(self.drive_folder_id or self.google_service_account_json)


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
