from dyar_ai_engine.config import load_settings
from dyar_ai_engine.ingest import DriveDownloadForbiddenError, ingest_from_drive


def test_default_settings_are_cpu_and_empty() -> None:
    settings = load_settings({})
    assert settings.device == "cpu"
    assert settings.drive_folder_id == ""
    assert settings.google_service_account_json == ""
    assert settings.data_root is None or settings.data_root == ""
    assert not settings.drive_configured()


def test_ingest_always_refused() -> None:
    try:
        ingest_from_drive(folder_id="anything")
    except DriveDownloadForbiddenError:
        return
    raise AssertionError("Drive ingest must be refused")
