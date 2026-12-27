import json

from dyar_ai_engine.cli import main


def test_cli_quantities_synthetic(tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["quantities", "--synthetic"]) == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["policy_id"] == "dyar-qs-v1"
    assert payload["verified"] is True
    assert payload["mismatch_count"] == 0
    assert payload["training"] is False
    assert "20.00" not in out
    assert "48.96" not in out
