"""Load service-account credentials from env secrets only. Never log the JSON."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from dyar_ai_engine.config import Settings
from dyar_ai_engine.constants import DRIVE_READONLY_SCOPE, OWNER_SETUP_STEPS
from dyar_ai_engine.drive.errors import DriveCredentialsMissingError

_REQUIRED_JSON_KEYS = ("type", "client_email", "private_key", "token_uri")


def credentials_status(settings: Settings) -> dict[str, bool | str | None]:
    """Sanitized presence flags for doctor/status. No secret values."""
    json_present = bool(settings.google_service_account_json)
    folder = bool(settings.drive_folder_id)
    data_root = bool(settings.data_root)
    artifact_root = bool(settings.artifact_root)
    ready = json_present and folder and data_root and artifact_root
    email: str | None = None
    parse_error: str | None = None
    if json_present:
        try:
            info = load_service_account_info(settings.google_service_account_json)
            raw_email = info.get("client_email")
            email = raw_email if isinstance(raw_email, str) else None
        except DriveCredentialsMissingError as exc:
            parse_error = exc.reason
    return {
        "service_account_json_present": json_present,
        "drive_folder_id_present": folder,
        "data_root_present": data_root,
        "artifact_root_present": artifact_root,
        "drive_ingest_ready": ready and parse_error is None,
        "service_account_email": email,
        "credentials_parse_error": parse_error,
        "oauth_scope": DRIVE_READONLY_SCOPE,
    }


def require_ingest_settings(settings: Settings) -> None:
    missing: list[str] = []
    if not settings.google_service_account_json:
        missing.append("GOOGLE_SERVICE_ACCOUNT_JSON")
    if not settings.drive_folder_id:
        missing.append("DYAR_DRIVE_FOLDER_ID")
    if not settings.data_root:
        missing.append("DYAR_DATA_ROOT")
    if not settings.artifact_root:
        missing.append("DYAR_ARTIFACT_ROOT")
    if missing:
        raise DriveCredentialsMissingError(
            "Missing required environment: " + ", ".join(missing)
        )
    load_service_account_info(settings.google_service_account_json)


def load_service_account_info(raw: str) -> dict[str, Any]:
    """Parse env value as JSON object or as a filesystem path to JSON."""
    if not raw or not raw.strip():
        raise DriveCredentialsMissingError("GOOGLE_SERVICE_ACCOUNT_JSON is empty")
    stripped = raw.strip()
    try:
        if stripped.startswith("{"):
            payload = json.loads(stripped)
        else:
            path = Path(stripped)
            if not path.is_file():
                raise DriveCredentialsMissingError(
                    "GOOGLE_SERVICE_ACCOUNT_JSON is not a JSON object and is not "
                    "an existing file path"
                )
            payload = json.loads(path.read_text(encoding="utf-8"))
    except DriveCredentialsMissingError:
        raise
    except json.JSONDecodeError as exc:
        raise DriveCredentialsMissingError(
            "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON"
        ) from exc
    except OSError as exc:
        raise DriveCredentialsMissingError(
            "GOOGLE_SERVICE_ACCOUNT_JSON file could not be read"
        ) from exc
    if not isinstance(payload, dict):
        raise DriveCredentialsMissingError(
            "GOOGLE_SERVICE_ACCOUNT_JSON must be a JSON object"
        )
    missing = [key for key in _REQUIRED_JSON_KEYS if not payload.get(key)]
    if missing:
        raise DriveCredentialsMissingError(
            "GOOGLE_SERVICE_ACCOUNT_JSON is missing required service-account fields"
        )
    if payload.get("type") != "service_account":
        raise DriveCredentialsMissingError(
            "GOOGLE_SERVICE_ACCOUNT_JSON type must be service_account"
        )
    return payload


def build_readonly_credentials(info: dict[str, Any]) -> object:
    """google.oauth2 service-account credentials with drive.readonly only."""
    try:
        from google.oauth2 import service_account
    except ImportError as exc:
        raise DriveCredentialsMissingError(
            "google-auth is not installed. Install dyar-ai-engine dependencies."
        ) from exc
    return service_account.Credentials.from_service_account_info(
        info,
        scopes=[DRIVE_READONLY_SCOPE],
    )


def setup_help() -> str:
    return OWNER_SETUP_STEPS
