import pytest

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.constants import DOCUMENTED_DRIVE_FOLDER_ID
from dyar_ai_engine.drive.errors import DriveGdownForbiddenError
from dyar_ai_engine.drive.gdown_fallback import assert_gdown_authorized


def test_gdown_refuses_documented_folder_even_when_flagged() -> None:
    settings = load_settings({"DYAR_ALLOW_GDOWN_PUBLIC": "1"})
    with pytest.raises(DriveGdownForbiddenError, match="not allowed"):
        assert_gdown_authorized(settings, DOCUMENTED_DRIVE_FOLDER_ID)


def test_gdown_requires_explicit_authorization() -> None:
    settings = load_settings({})
    with pytest.raises(DriveGdownForbiddenError, match="gdown is disabled"):
        assert_gdown_authorized(settings, "publicFolderIdValue1")


def test_gdown_allows_other_folder_when_authorized() -> None:
    settings = load_settings(
        {
            "DYAR_ALLOW_GDOWN_PUBLIC": "1",
            "DYAR_GDOWN_PUBLIC_FOLDER_ID": "publicFolderIdValue1",
        }
    )
    assert assert_gdown_authorized(settings, "publicFolderIdValue1") == "publicFolderIdValue1"
