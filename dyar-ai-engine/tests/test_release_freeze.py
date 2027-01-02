"""Release freeze and source labels. No company files."""

from pathlib import Path

from dyar_ai_engine.estimator.labels import evidence_text, source_kind
from dyar_ai_engine.release.freeze import build_freeze


def test_source_kind_distinguishes_engineering_ml_history_and_missing() -> None:
    assert source_kind("engineering_calculation") == "قياس هندسي موثّق"
    assert source_kind("trained_model") == "تنبؤ نموذج"
    assert source_kind("historical_retrieval") == "تقدير تاريخي"
    assert source_kind("unknown") == "قيمة غير محلولة"
    assert source_kind("historical_retrieval", "unresolved") == "قيمة غير محلولة"
    assert evidence_text(["historical_median projects=2"]) == "historical_median projects=2"
    assert evidence_text([]) == "—"


def test_freeze_manifest_pins_protocol_and_default(tmp_path: Path) -> None:
    payload = build_freeze(tmp_path, commit="abc123")
    assert payload["commit"] == "abc123"
    assert payload["selected_default"] == "v1sel_median"
    assert payload["etl_version"] == "v3"
    assert payload["target_rule"] == "contracted"
    assert payload["protocol"] == "eval-2"
    assert payload["holdout_opened"] is False
    assert payload["acceptance"]["status"] == "CONDITIONAL INTERNAL PILOT"
    assert payload["metric_definitions"]
    assert payload["artifacts"] == {}
