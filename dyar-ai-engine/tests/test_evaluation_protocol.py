"""Synthetic checks for the frozen evaluation protocol. No company files."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pandas as pd
import pytest

from dyar_ai_engine.evaluation.errors import IncomparableResultsError, LeakageError, ProtocolError
from dyar_ai_engine.evaluation.fold import FoldData, ProjectDocuments
from dyar_ai_engine.evaluation.guards import (
    SharedArtifact,
    admit_artifact,
    check_duplicate_projects,
    check_group_split,
    check_predicted_keys,
    check_prices_as_of,
    check_split,
    materialize_tables,
    write_provenance,
)
from dyar_ai_engine.evaluation.identity import IdentityMap
from dyar_ai_engine.evaluation.isolation import run_isolated
from dyar_ai_engine.evaluation.metrics import aggregate, score_project
from dyar_ai_engine.evaluation.protocol import PROTOCOL_HASH, protocol_hash
from dyar_ai_engine.evaluation.stats import paired_differences, require_comparable, summarize_paired
from dyar_ai_engine.evaluation.targets import (
    LEGACY_RULE,
    PRIMARY_RULE,
    ProjectTargets,
    TargetItem,
    build_targets,
    fingerprint,
)
from dyar_ai_engine.mvp.types import PredictedLine, PredictionResult

KEY_A = "flooring|tile|m2|d:aaa"
KEY_B = "paint|wall|m2|d:bbb"
KEY_C = "door|wood|pcs|d:ccc"


def _line(key: str, quantity: str, rate: str, unit: str = "m2") -> PredictedLine:
    qty = Decimal(quantity)
    price = Decimal(rate)
    total = (qty * price).quantize(Decimal("0.01"))
    return PredictedLine(
        item_code=key,
        description_ar="synthetic",
        category="flooring",
        unit=unit,
        quantity=qty,
        unit_rate=price,
        line_total=total,
        total_complete=True,
        inclusion="required",
    )


def _result(*lines: PredictedLine) -> PredictionResult:
    total = sum((line.line_total or Decimal("0") for line in lines), Decimal("0"))
    return PredictionResult(
        run_id="synthetic",
        lines=list(lines),
        category_totals={"flooring": total},
        project_total=total,
        project_total_complete=True,
        pipeline="synthetic",
    )


def _targets() -> ProjectTargets:
    return ProjectTargets(
        "anon-eval",
        (
            TargetItem(KEY_A, "m2", "required", Decimal("10"), Decimal("5")),
            TargetItem(KEY_B, "m2", "zero", Decimal("0"), Decimal("2")),
            TargetItem(KEY_C, "pcs", "required", Decimal("3"), Decimal("7")),
        ),
    )


def test_protocol_hash_is_stable() -> None:
    current = protocol_hash()
    assert len(current) == 64
    if PROTOCOL_HASH:
        assert current == PROTOCOL_HASH


def test_fingerprint_includes_version_and_rule() -> None:
    targets = {"anon-eval": _targets()}
    left = fingerprint(targets, etl_version="v2", rule=PRIMARY_RULE)
    right = fingerprint(targets, etl_version="v3", rule=PRIMARY_RULE)
    legacy = fingerprint(targets, etl_version="v2", rule=LEGACY_RULE)
    assert left["all"] != right["all"]
    assert left["all"] != legacy["all"]
    assert left["items"] == right["items"]


def test_latest_sheet_and_legacy_last_present_differ() -> None:
    contracted = pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": KEY_A,
                "quantity.presence": "present",
                "quantity.value": "4",
                "source.document_id": "d1",
                "source.worksheet": "client",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": KEY_A,
                "quantity.presence": "present",
                "quantity.value": "9",
                "source.document_id": "d1",
                "source.worksheet": "revision",
            },
        ]
    )
    prices = pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": KEY_A,
                "amount.presence": "present",
                "amount.value": "5",
            }
        ]
    )
    latest = build_targets(contracted, prices, rule=PRIMARY_RULE)["anon-a"].items[0]
    legacy = build_targets(contracted, prices, rule=LEGACY_RULE)["anon-a"].items[0]
    assert latest.quantity == Decimal("9")
    assert latest.versions_disagree is True
    assert legacy.quantity == Decimal("9")


def test_required_and_listed_views_are_both_reported() -> None:
    scored = score_project(_result(_line(KEY_A, "10", "5")), _targets(), IdentityMap())
    assert scored["listed"]["actual"] == 3
    assert scored["required"]["actual"] == 2
    assert scored["required"]["matched"] == 1
    assert scored["quantity"]["coverage"] == 0.5
    assert scored["quantity"]["all_target_error"] == 0.5
    assert "m2" in scored["quantity"]["units"]
    assert "pcs" in scored["quantity"]["units"]
    summary = aggregate({"anon-eval": scored})
    assert summary["required"]["macro"]["f1"] == scored["required"]["f1"]
    assert summary["listed"]["micro"]["actual"] == 3


def test_units_are_not_mixed_in_the_headline() -> None:
    scored = score_project(
        _result(_line(KEY_A, "12", "5"), _line(KEY_C, "3", "7", unit="pcs")),
        _targets(),
        IdentityMap(),
    )
    units = scored["quantity"]["units"]
    assert Decimal(units["m2"]["abs"]) == Decimal("2")
    assert Decimal(units["pcs"]["abs"]) == Decimal("0")


def test_split_and_group_guards_fail_when_violated() -> None:
    with pytest.raises(LeakageError, match="training project"):
        check_split(["anon-a", "anon-b"], "anon-b", locked_id=None)
    with pytest.raises(LeakageError, match="locked"):
        check_split(["anon-a"], "anon-b", locked_id="anon-a")
    with pytest.raises(LeakageError, match="both sides"):
        check_group_split(["building-1"], ["building-1"])
    with pytest.raises(LeakageError, match="no source"):
        check_group_split(["building-1"], [""])


def test_materialize_tables_drops_the_evaluated_project(tmp_path: Path) -> None:
    source = tmp_path / "src"
    source.mkdir()
    pd.DataFrame(
        [
            {"anon_id": "anon-train", "catalog_key": KEY_A, "quantity.value": "1"},
            {"anon_id": "anon-eval", "catalog_key": KEY_B, "quantity.value": "2"},
        ]
    ).to_parquet(source / "contracted_quantities.parquet")
    pd.DataFrame(
        [
            {"catalog_key": KEY_A, "description_normalized": "train"},
            {"catalog_key": KEY_B, "description_normalized": "eval-only"},
        ]
    ).to_parquet(source / "boq_catalog.parquet")
    dest = tmp_path / "fold"
    materialize_tables(source, dest, excluded={"anon-eval"})
    kept = pd.read_parquet(dest / "contracted_quantities.parquet")
    catalog = pd.read_parquet(dest / "boq_catalog.parquet")
    assert set(kept["anon_id"]) == {"anon-train"}
    assert set(catalog["catalog_key"]) == {KEY_A}


def test_future_and_unreadable_prices_are_refused() -> None:
    future = pd.DataFrame([{"price_date_original": "2027-06-01"}])
    with pytest.raises(LeakageError, match="after the prediction date"):
        check_prices_as_of(future, cutoff=__import__("datetime").date(2027, 1, 1))
    bad = pd.DataFrame([{"price_date_original": "not-a-date"}])
    with pytest.raises(LeakageError, match="cannot be read"):
        check_prices_as_of(bad, cutoff=__import__("datetime").date(2027, 1, 1))
    undated = pd.DataFrame([{"price_date_original": ""}])
    assert check_prices_as_of(undated, cutoff=None) == {"dated": 0, "undated": 1}


def test_duplicate_projects_and_revealed_keys_fail() -> None:
    same = ProjectTargets(
        "x", (TargetItem(KEY_A, "m2", "required", Decimal("10"), Decimal("1")),)
    )
    with pytest.raises(LeakageError, match="nearly the same BOQ"):
        check_duplicate_projects({"a": same, "b": same}, {"a": ["h1"], "b": ["h2"]})
    with pytest.raises(LeakageError, match="two projects"):
        check_duplicate_projects(
            {
                "a": same,
                "b": ProjectTargets(
                    "y", (TargetItem(KEY_B, "m2", "required", Decimal("1"), Decimal("1")),)
                ),
            },
            {"a": ["shared"], "b": ["shared"]},
        )
    with pytest.raises(LeakageError, match="evaluated project's own BOQ"):
        check_predicted_keys([KEY_B], [KEY_B], [KEY_A])


def test_fitted_artifact_without_fold_path_is_refused(tmp_path: Path) -> None:
    model = tmp_path / "model.bin"
    model.write_bytes(b"weights")
    write_provenance(model, kind="fitted", fitted_on=["anon-train"])
    with pytest.raises(LeakageError, match="every fold"):
        admit_artifact(
            SharedArtifact("model.bin", "fitted"),
            source_root=tmp_path,
            fold_root=tmp_path / "fold",
            evaluated="anon-eval",
            locked_id="anon-lock",
        )


def test_outer_fold_cannot_score_itself(tmp_path: Path) -> None:
    fold = FoldData(
        project_id="anon-eval",
        train_ids=("anon-train",),
        artifact_root=tmp_path,
        documents=ProjectDocuments(),
        train_documents={},
    )
    with pytest.raises(ProtocolError, match="cannot be scored"):
        fold.score(_result(_line(KEY_A, "1", "1")))


def test_isolation_records_a_withheld_read(tmp_path: Path) -> None:
    secret = tmp_path / "secret"
    secret.mkdir()
    (secret / "target.txt").write_text("no", encoding="utf-8")
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    with pytest.raises(LeakageError, match="withheld"):
        run_isolated(
            _read_secret,
            (secret / "target.txt",),
            read=[allowed],
            write=[allowed],
            forbidden=[secret],
        )


def test_billed_rule_marks_a_project_without_billing_unresolved() -> None:
    contracted = pd.DataFrame(
        [
            {
                "anon_id": "anon-bill",
                "catalog_key": KEY_A,
                "quantity.presence": "missing",
                "quantity.value": "",
                "source.document_id": "d1",
                "source.worksheet": "boq",
            },
            {
                "anon_id": "anon-bill",
                "catalog_key": KEY_B,
                "quantity.presence": "present",
                "quantity.value": "4",
                "source.document_id": "d1",
                "source.worksheet": "boq",
            },
            {
                "anon_id": "anon-none",
                "catalog_key": KEY_C,
                "quantity.presence": "missing",
                "quantity.value": "",
                "source.document_id": "d2",
                "source.worksheet": "boq",
            },
        ]
    )
    prices = pd.DataFrame(
        columns=["anon_id", "catalog_key", "amount.presence", "amount.value"]
    )
    executed = pd.DataFrame(
        [
            {
                "anon_id": "anon-bill",
                "catalog_key": KEY_A,
                "quantity.presence": "present",
                "quantity.value": "2",
            }
        ]
    )
    built = build_targets(
        contracted, prices, rule="contracted_or_billed", executed=executed
    )
    by_key = {item.key: item.status for item in built["anon-bill"].items}
    assert by_key[KEY_A] == "required"
    assert by_key[KEY_B] == "required"
    assert built["anon-none"].items[0].status == "unresolved"


def test_comparable_cost_does_not_borrow_the_actual_rate() -> None:
    line = _line(KEY_A, "10", "5")
    missing = line.model_copy(update={"unit_rate": None, "line_total": None})
    scored = score_project(_result(missing), _targets(), IdentityMap())
    assert scored["comparable_cost"]["substitutes_actual_rate"] is False
    assert scored["comparable_cost"]["missing_predicted_rate"] == 1
    assert scored["comparable_cost"]["compared"] == 0


def test_results_on_different_targets_are_incomparable() -> None:
    left = {
        "target_fingerprint": {"all": "a"},
        "identity_fingerprint": "i",
        "projects": ["p"],
        "protocol_hash": "h",
    }
    right = {**left, "target_fingerprint": {"all": "b"}}
    with pytest.raises(IncomparableResultsError, match="target_fingerprint"):
        require_comparable(left, right)
    diffs = paired_differences({"p": 0.6}, {"p": 0.5})
    summary = summarize_paired(diffs, higher_is_better=True)
    assert summary["wins"] == 1
    assert summary["mean"] == pytest.approx(0.1)


def _read_secret(path: Path) -> str:
    return path.read_text(encoding="utf-8")
