import json

from dyar_ai_engine.cli import main


def test_cli_train_synthetic(tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["train", "--synthetic"]) == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["synthetic"] is True
    assert payload["independent_real_projects"] is False
    assert payload["holdout_unlocked"] is False
    assert payload["holdout_used"] is False
    assert payload["training"] is True
    assert payload["n_development_projects"] == 9
    assert payload["catboost_used"] is False
    assert payload["models_committed"] is False
    assert payload["tasks"]["A"]["selected"]
    assert "f1" in payload["tasks"]["A"]["metrics"]
    assert "wape" in payload["tasks"]["B"]["metrics"]
    assert "SYNTH-ML-HOLD" not in out
    assert "executed" not in out
    assert "final_cost" not in out
    assert "96000" not in out


def test_cli_train_real_blocked(capsys) -> None:
    assert main(["train"]) == 3
    err = capsys.readouterr().err
    assert "holdout stays locked" in err
