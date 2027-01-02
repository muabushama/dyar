"""Synthetic checks for DYAR supervised LOPO training. No company files."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pandas as pd
import pytest

from dyar_ai_engine.evaluation.guards import provenance_path
from dyar_ai_engine.train.errors import HoldoutTrainingError
from dyar_ai_engine.train.supervised import (
    catboost_gate,
    development_ids,
    refuse_locked,
    run_supervised,
    sha256_file,
)
from dyar_ai_engine.train.supervised_plugin import experiment

KEYS = (
    "paint|nospec|m2|d:aaa",
    "door|nospec|pcs|d:bbb",
    "tile|nospec|m2|d:ccc",
)


def _write_tables(root: Path, *, holdout: bool = False) -> None:
    directory = root / "etl" / "v3"
    directory.mkdir(parents=True)
    projects = [
        {"anon_id": "anon-a", "split": "development"},
        {"anon_id": "anon-b", "split": "development"},
        {"anon_id": "anon-c", "split": "development"},
        {"anon_id": "anon-d", "split": "development"},
    ]
    if holdout:
        projects.append({"anon_id": "anon-hold", "split": "holdout"})
    pd.DataFrame(projects).to_parquet(directory / "projects.parquet", index=False)
    pd.DataFrame(
        [
            {
                "catalog_key": key,
                "family": key.split("|")[0],
                "spec": "nospec",
                "description_normalized": key,
                "unit": key.split("|")[2],
                "match_status": "unmatched",
            }
            for key in KEYS
        ]
    ).to_parquet(directory / "boq_catalog.parquet", index=False)
    contracted = []
    prices = []
    executed = []
    quantities = {
        "anon-a": {"paint|nospec|m2|d:aaa": "10", "door|nospec|pcs|d:bbb": "2"},
        "anon-b": {"paint|nospec|m2|d:aaa": "12", "tile|nospec|m2|d:ccc": "8"},
        "anon-c": {
            "paint|nospec|m2|d:aaa": "11",
            "door|nospec|pcs|d:bbb": "3",
            "tile|nospec|m2|d:ccc": "9",
        },
        "anon-d": {"paint|nospec|m2|d:aaa": "13", "door|nospec|pcs|d:bbb": "4"},
    }
    for anon, items in quantities.items():
        for key, qty in items.items():
            contracted.append(
                {
                    "anon_id": anon,
                    "catalog_key": key,
                    "quantity.presence": "present",
                    "quantity.value": qty,
                    "source.document_id": f"doc-{anon}",
                    "source.worksheet": "boq",
                    "source.sha256": f"sha-{anon}",
                }
            )
            prices.append(
                {
                    "anon_id": anon,
                    "catalog_key": key,
                    "amount.presence": "present",
                    "amount.value": "100",
                    "price_date_original": "",
                    "source.sha256": f"sha-{anon}",
                }
            )
            executed.append(
                {
                    "anon_id": anon,
                    "catalog_key": key,
                    "quantity.presence": "present",
                    "quantity.value": qty,
                    "source.sha256": f"sha-{anon}",
                }
            )
        contracted.append(
            {
                "anon_id": anon,
                "catalog_key": (
                    "tile|nospec|m2|d:ccc" if anon != "anon-b" else "door|nospec|pcs|d:bbb"
                ),
                "quantity.presence": "zero",
                "quantity.value": "0",
                "source.document_id": f"doc-{anon}",
                "source.worksheet": "boq",
                "source.sha256": f"sha-{anon}",
            }
        )
    if holdout:
        contracted.append(
            {
                "anon_id": "anon-hold",
                "catalog_key": KEYS[0],
                "quantity.presence": "present",
                "quantity.value": "99",
                "source.document_id": "doc-hold",
                "source.worksheet": "boq",
                "source.sha256": "sha-hold",
            }
        )
    pd.DataFrame(contracted).to_parquet(directory / "contracted_quantities.parquet", index=False)
    pd.DataFrame(prices).to_parquet(directory / "price_history.parquet", index=False)
    pd.DataFrame(executed).to_parquet(directory / "executed_quantities.parquet", index=False)
    pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "total.presence": "missing",
                "total.value": None,
            },
            {
                "anon_id": "anon-b",
                "total.presence": "present",
                "total.value": "1000",
            },
            {
                "anon_id": "anon-c",
                "total.presence": "missing",
                "total.value": None,
            },
            {
                "anon_id": "anon-d",
                "total.presence": "missing",
                "total.value": None,
            },
        ]
    ).to_parquet(directory / "payment_certificates.parquet", index=False)


def test_catboost_stays_gated() -> None:
    ok, reason = catboost_gate(8)
    assert ok is False
    assert "CatBoost skipped" in reason


def test_holdout_rows_are_refused(tmp_path: Path) -> None:
    _write_tables(tmp_path, holdout=True)
    with pytest.raises(HoldoutTrainingError):
        development_ids(tmp_path)
    with pytest.raises(HoldoutTrainingError):
        refuse_locked(tmp_path, "anon-hold")


def test_supervised_lopo_writes_provenance(tmp_path: Path) -> None:
    tables = tmp_path / "tables"
    out = tmp_path / "out"
    _write_tables(tables)
    payload = run_supervised(artifact_root=tables, output_dir=out, work_dir=tmp_path / "work")
    assert payload["holdout_used"] is False
    assert payload["catboost_used"] is False
    assert payload["n_projects"] == 4
    assert payload["default_unchanged"] is True
    assert payload["experiment_i"]["available"] is False
    assert payload["certificate_support"]["cost_model_trained"] is False
    for project in payload["projects"]:
        artifact = out / "folds" / project / "model.joblib"
        assert artifact.is_file()
        provenance = provenance_path(artifact)
        assert provenance.is_file()
        record = pd.read_json(provenance, typ="series")
        assert project not in set(record["fitted_on"])
        assert record["sha256"] == sha256_file(artifact)
        choice = payload["choices"][project]
        assert choice["qty_choice"] in {"median", "ridge", "rf"}
    mapped = payload["candidate"]["mapped"]
    assert mapped["comparable_cost"]["substitutes_actual_rate"] is False
    assert Decimal(str(mapped["required"]["macro"]["f1"])) >= 0
    assert experiment.code == "H"
    assert experiment.factory is not None


def test_plugin_strategy_never_trains_on_evaluated_project(tmp_path: Path) -> None:
    tables = tmp_path / "tables"
    _write_tables(tables)
    from dyar_ai_engine.evaluation.fold import FoldData, ProjectDocuments
    from dyar_ai_engine.train.supervised import keep_required_rows, materialize_fold

    fold_root = tmp_path / "fold"
    built = materialize_fold(tables, fold_root, evaluated="anon-a")
    keep_required_rows(fold_root)
    fold = FoldData(
        project_id="anon-a",
        train_ids=built.train_ids,
        artifact_root=fold_root,
        documents=ProjectDocuments(),
        train_documents={},
        etl_version="v3",
        target_rule="contracted",
    )
    strategy = experiment.factory()
    strategy.fit(fold)
    result = strategy.predict(fold)
    assert result.target_anon_id == "anon-a"
    history = {item.catalog_key for item in built.index.items}
    assert all(line.item_code in history for line in result.lines)
    assert "anon-a" not in strategy.fitted.train_ids
