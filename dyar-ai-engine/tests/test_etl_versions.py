"""ETL table selection: v2 unless asked, one version per run, no silent fallback."""

import json
from decimal import Decimal
from pathlib import Path

import pandas as pd
import pytest

from dyar_ai_engine.etl.development import build_v3
from dyar_ai_engine.etl.versions import etl_root, resolve_etl_version
from dyar_ai_engine.mvp.development import HoldoutLockError
from dyar_ai_engine.mvp.evaluate import actual_rows, load_price_map
from dyar_ai_engine.mvp.predict import run_predict
from dyar_ai_engine.mvp.retrieve import load_index

KEY = "flooring|synthetic|m2|d:0"


@pytest.fixture(autouse=True)
def _no_ambient_version(monkeypatch) -> None:
    monkeypatch.delenv("DYAR_ETL_VERSION", raising=False)
    monkeypatch.delenv("DYAR_ETL_REPEATED_HEADERS", raising=False)


def _tables(root: Path, version: str, quantity: str) -> None:
    directory = root / "etl" / version
    directory.mkdir(parents=True)
    base = {"anon_id": "anon-a", "catalog_key": KEY}
    quantity_row = {**base, "quantity.presence": "present", "quantity.value": quantity}
    pd.DataFrame([quantity_row]).to_parquet(directory / "contracted_quantities.parquet")
    price = {**base, "amount.presence": "present", "amount.value": quantity}
    pd.DataFrame([price]).to_parquet(directory / "price_history.parquet")
    item = {"description_normalized": "synthetic", "family": "flooring", "unit": "m2"}
    pd.DataFrame([{"catalog_key": KEY, **item}]).to_parquet(directory / "boq_catalog.parquet")


def _seen(root: Path, version: str | None = None) -> set[Decimal]:
    index = load_index(root, exclude_anon_id=None, holdout_anon_id=None, etl_version=version)
    return {
        index.items[0].qty_by_project["anon-a"],
        Decimal(str(actual_rows(root, "anon-a", version)[0]["quantity.value"])),
        load_price_map(root, version)[("anon-a", KEY)],
    }


def test_default_env_and_argument_select_every_table_together(tmp_path, monkeypatch) -> None:
    _tables(tmp_path, "v2", "2")
    _tables(tmp_path, "v3", "3")
    assert _seen(tmp_path) == {Decimal("2")}
    assert _seen(tmp_path, "v3") == {Decimal("3")}
    monkeypatch.setenv("DYAR_ETL_VERSION", "v3")
    assert _seen(tmp_path) == {Decimal("3")}
    assert _seen(tmp_path, "v2") == {Decimal("2")}


def test_missing_version_fails_instead_of_falling_back(tmp_path) -> None:
    _tables(tmp_path, "v2", "2")
    with pytest.raises(FileNotFoundError, match="v3"):
        etl_root(tmp_path, "v3")
    with pytest.raises(FileNotFoundError, match="v3"):
        load_price_map(tmp_path, "v3")


def test_unknown_version_is_rejected(monkeypatch) -> None:
    monkeypatch.setenv("DYAR_ETL_VERSION", "../v2")
    with pytest.raises(ValueError, match="unknown ETL version"):
        resolve_etl_version()


def test_prediction_records_the_version(tmp_path) -> None:
    _tables(tmp_path, "v2", "2")
    _tables(tmp_path, "v3", "3")
    info = tmp_path / "info.txt"
    info.write_text("synthetic", encoding="utf-8")
    run = run_predict(
        artifact_root=tmp_path,
        drawing=None,
        design=None,
        info=info,
        pipeline="v1sel_v2qty",
        emit_excel=False,
        etl_version="v3",
    )
    meta = json.loads((run.directory / "run-meta.json").read_text(encoding="utf-8"))
    assert meta["etl_version"] == "v3"
    assert {line.quantity for line in run.result.lines} == {Decimal("3")}


def test_v3_build_needs_the_lock_and_the_corrected_policy(tmp_path, monkeypatch) -> None:
    arguments = {"data_root": tmp_path, "artifact_root": tmp_path, "drive_folder_id": "x"}
    with pytest.raises(HoldoutLockError):
        build_v3(**arguments)
    monkeypatch.setenv("DYAR_ETL_REPEATED_HEADERS", "last")
    with pytest.raises(RuntimeError, match="unset"):
        build_v3(**arguments)
    assert not (tmp_path / "etl").exists()
