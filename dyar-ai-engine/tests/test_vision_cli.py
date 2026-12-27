import json

from dyar_ai_engine.cli import main


def test_cli_vision_synthetic(tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_DATA_ROOT", str(tmp_path / "data"))
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["vision", "--synthetic"]) == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["pdf_backend"] == "pypdf"
    assert payload["renderer"] == "embedded_images"
    assert payload["remote_api"] is False
    assert payload["training"] is False
    assert payload["verified"] is True
    assert payload["precision"] == "1.00"
    assert payload["recall"] == "1.00"
    assert "oak" not in out.casefold()
    assert "acme" not in out.casefold()
    assert "600x600" not in out
