import json

from dyar_ai_engine.cli import main


def test_cli_pricing_synthetic(tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["pricing", "--synthetic"]) == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["exact"] >= 1
    assert payload["equivalent"] >= 1
    assert payload["historical"] >= 1
    assert payload["unknown"] >= 1
    assert payload["stale"] >= 1
    assert payload["invented_market"] is False
    assert payload["training"] is False
    assert payload["holdout_prices_used"] is False
    assert "87.50" not in out
    assert "140.00" not in out
    assert "99.00" not in out
