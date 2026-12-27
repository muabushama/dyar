import json

from dyar_ai_engine.cli import main


def test_cli_drawings_synthetic(tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_DATA_ROOT", str(tmp_path / "data"))
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["drawings", "--synthetic"]) == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["extraction_mode"] == "vector"
    assert payload["pdf_backend"] == "pypdf"
    assert payload["pymupdf_default"] is False
    assert payload["verified"] is True
    assert payload["training"] is False
    assert "20.00" not in out
