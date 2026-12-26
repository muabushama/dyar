import pytest

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.drive.errors import DriveCredentialsMissingError
from dyar_ai_engine.ingest import ingest_from_drive


def test_default_settings_are_cpu_and_empty() -> None:
    settings = load_settings({})
    assert settings.device == "cpu"
    assert settings.drive_folder_id == ""
    assert settings.google_service_account_json == ""
    assert settings.data_root == ""
    assert not settings.drive_configured()


def test_ingest_without_credentials_raises() -> None:
    settings = load_settings({})
    with pytest.raises(DriveCredentialsMissingError, match="Missing required environment"):
        ingest_from_drive(settings=settings)


def test_max_file_bytes_and_gdown_flags() -> None:
    settings = load_settings(
        {
            "DYAR_MAX_FILE_BYTES": "1024",
            "DYAR_ALLOW_GDOWN_PUBLIC": "1",
            "DYAR_GDOWN_PUBLIC_FOLDER_ID": "publicFolderIdValue1",
        }
    )
    assert settings.max_file_bytes == 1024
    assert settings.allow_gdown_public is True
    assert settings.gdown_public_folder_id == "publicFolderIdValue1"
