import json

from dyar_ai_engine.cli import main
from dyar_ai_engine.finance.engine import load_packaged_golden, run_certificate
from dyar_ai_engine.finance.rounding import quantize_money
from dyar_ai_engine.money import money_add, money_mul, money_sub


def test_cli_finance_synthetic(tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path / "artifacts"))
    assert main(["finance", "--synthetic"]) == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["excel_formula_eval"] is False
    assert payload["training"] is False
    assert payload["goldens"]["complete.json"]["verified"] is True
    assert payload["goldens"]["incomplete.json"]["verified"] is False
    assert payload["pending_approvals"]
    assert "4422.50" not in out
    traces = tmp_path / "artifacts" / "finance" / "v1" / "SYN-CERT-COMPLETE-traces.json"
    assert traces.is_file()
    dumped = json.loads(traces.read_text(encoding="utf-8"))
    assert dumped["traces"]


def test_money_helpers_and_rounding() -> None:
    assert money_sub(money_add(money_mul("10", "2"), "1"), "3") == 18
    assert quantize_money(money_mul("1", "1.005")) == money_mul("1", "1.01")


def test_unreviewed_complete_is_not_verified() -> None:
    cert = load_packaged_golden("complete.json")
    cert = cert.model_copy(update={"review_status": "unreviewed"})
    result = run_certificate(cert)
    assert result.internally_consistent is True
    assert result.verified is False
