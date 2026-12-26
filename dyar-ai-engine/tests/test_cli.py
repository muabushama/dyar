import json

from dyar_ai_engine.cli import main
from dyar_ai_engine.constants import DRIVE_DOWNLOAD_FORBIDDEN_MESSAGE, PHASE, __version__


def test_version(capsys) -> None:
    assert main(["version"]) == 0
    out = capsys.readouterr().out
    assert __version__ in out
    assert PHASE in out


def test_parts(capsys) -> None:
    assert main(["parts"]) == 0
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert len(lines) == 12


def test_status_json(capsys) -> None:
    assert main(["status"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["drive_download"] is False
    assert payload["training"] is False
    assert payload["erp_integration"] is False
    assert len(payload["parts"]) == 12


def test_doctor(capsys) -> None:
    code = main(["doctor"])
    payload = json.loads(capsys.readouterr().out)
    assert payload["drive_download_enabled"] is False
    assert payload["device"] == "cpu"
    assert code == 0


def test_ingest_drive_refused(capsys) -> None:
    assert main(["ingest", "--drive"]) == 2
    err = capsys.readouterr().err
    assert "forbids downloading" in err
    assert DRIVE_DOWNLOAD_FORBIDDEN_MESSAGE.split(".")[0] in err


def test_fixtures_write(tmp_path, capsys) -> None:
    out = tmp_path / "synthetic"
    assert main(["fixtures", "--out", str(out)]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["marker"] == "SYNTHETIC"
    assert (out / "boq_lines.csv").is_file()
