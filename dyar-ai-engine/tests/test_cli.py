import json

from dyar_ai_engine.cli import main
from dyar_ai_engine.constants import OWNER_SETUP_STEPS, PHASE, __version__


def test_version(capsys) -> None:
    assert main(["version"]) == 0
    out = capsys.readouterr().out
    assert __version__ in out
    assert PHASE in out


def test_parts(capsys) -> None:
    assert main(["parts"]) == 0
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert len(lines) == 12


def _clear_drive_env(monkeypatch) -> None:
    for key in (
        "GOOGLE_SERVICE_ACCOUNT_JSON",
        "DYAR_DRIVE_FOLDER_ID",
        "DYAR_DATA_ROOT",
        "DYAR_ARTIFACT_ROOT",
    ):
        monkeypatch.delenv(key, raising=False)


def test_status_json(capsys, monkeypatch) -> None:
    _clear_drive_env(monkeypatch)
    assert main(["status"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["drive_ingest_ready"] is False
    assert payload["training"] is False
    assert payload["erp_integration"] is False
    assert len(payload["parts"]) == 12


def test_doctor(capsys, monkeypatch) -> None:
    _clear_drive_env(monkeypatch)
    code = main(["doctor"])
    payload = json.loads(capsys.readouterr().out)
    assert payload["drive_ingest_ready"] is False
    assert payload["drive_credentials_present"] is False
    assert payload["device"] == "cpu"
    assert payload["training"] is False
    assert code == 0


def test_ingest_drive_without_credentials_prints_setup(capsys, monkeypatch) -> None:
    _clear_drive_env(monkeypatch)
    assert main(["ingest", "--drive"]) == 3
    err = capsys.readouterr().err
    assert "Missing required environment" in err
    assert "Share that folder with the service account email as Viewer" in err
    assert OWNER_SETUP_STEPS.splitlines()[0] in err


def test_discover_without_credentials(capsys, monkeypatch) -> None:
    _clear_drive_env(monkeypatch)
    assert main(["discover"]) == 3
    err = capsys.readouterr().err
    assert "GOOGLE_SERVICE_ACCOUNT_JSON" in err


def test_gdown_refuses_confidential_folder(capsys) -> None:
    folder = "16FMoe27h_M9WoILMcknhP5uMkohBzmqc"
    assert main(["ingest", "--gdown-public", "--folder-id", folder]) == 2
    err = capsys.readouterr().err
    assert "gdown is not allowed" in err


def test_fixtures_write(tmp_path, capsys) -> None:
    out = tmp_path / "synthetic"
    assert main(["fixtures", "--out", str(out)]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["marker"] == "SYNTHETIC"
    assert (out / "boq_lines.csv").is_file()
