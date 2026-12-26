import json
import logging

import pytest

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.constants import DRIVE_READONLY_SCOPE, OWNER_SETUP_STEPS
from dyar_ai_engine.drive.auth import (
    credentials_status,
    load_service_account_info,
    require_ingest_settings,
)
from dyar_ai_engine.drive.errors import DriveCredentialsMissingError

FAKE_SA = {
    "type": "service_account",
    "client_email": "dyar-ingest@example.iam.gserviceaccount.com",
    "private_key": "-----BEGIN PRIVATE KEY-----\nMIIEFAKE\n-----END PRIVATE KEY-----\n",
    "token_uri": "https://oauth2.googleapis.com/token",
}


def test_load_json_object() -> None:
    info = load_service_account_info(json.dumps(FAKE_SA))
    assert info["client_email"] == FAKE_SA["client_email"]
    assert info["type"] == "service_account"


def test_load_from_path(tmp_path) -> None:
    path = tmp_path / "sa.json"
    path.write_text(json.dumps(FAKE_SA), encoding="utf-8")
    info = load_service_account_info(str(path))
    assert info["client_email"].endswith("@example.iam.gserviceaccount.com")


def test_invalid_json_does_not_include_payload() -> None:
    try:
        load_service_account_info('{ "type": "service_account", "private_key": "SECRET_VALUE" ')
    except DriveCredentialsMissingError as exc:
        assert "SECRET_VALUE" not in str(exc)
        assert "not valid JSON" in str(exc)
        return
    raise AssertionError("expected parse error")


def test_missing_env_includes_owner_setup() -> None:
    settings = load_settings({})
    with pytest.raises(DriveCredentialsMissingError) as caught:
        require_ingest_settings(settings)
    text = str(caught.value)
    assert "GOOGLE_SERVICE_ACCOUNT_JSON" in text
    assert "DYAR_DATA_ROOT" in text
    assert OWNER_SETUP_STEPS.splitlines()[0] in text
    assert "Do not make the original folder public" in text or "Do not set the folder" in text


def test_credentials_status_has_no_private_key(caplog) -> None:
    caplog.set_level(logging.DEBUG)
    settings = load_settings({"GOOGLE_SERVICE_ACCOUNT_JSON": json.dumps(FAKE_SA)})
    status = credentials_status(settings)
    assert status["service_account_json_present"] is True
    assert status["drive_ingest_ready"] is False
    assert status["oauth_scope"] == DRIVE_READONLY_SCOPE
    assert "MIIEFAKE" not in json.dumps(status)
    assert "BEGIN PRIVATE KEY" not in caplog.text
