"""Unused shared-template rows must not count as historical work."""

from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.mvp.retrieve import load_index


def _tables(root: Path) -> None:
    directory = root / "etl" / "v2"
    directory.mkdir(parents=True)
    work = "paint|nospec|m2|d:aaa"
    unused = "ceramic_tile|nospec|m2|d:bbb"
    pd.DataFrame(
        [
            {
                "catalog_key": work,
                "family": "paint",
                "spec": "",
                "description_normalized": "دهان حوائط",
                "unit": "m2",
                "match_status": "unmatched",
            },
            {
                "catalog_key": unused,
                "family": "ceramic_tile",
                "spec": "",
                "description_normalized": "سيراميك",
                "unit": "m2",
                "match_status": "unmatched",
            },
        ]
    ).to_parquet(directory / "boq_catalog.parquet", index=False)
    pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": work,
                "quantity.presence": "present",
                "quantity.value": "10",
                "source.document_id": "doc-a",
                "source.worksheet": "boq",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": work,
                "quantity.presence": "present",
                "quantity.value": "20",
                "source.document_id": "doc-b",
                "source.worksheet": "boq",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": unused,
                "quantity.presence": "missing",
                "quantity.value": None,
                "source.document_id": "doc-a",
                "source.worksheet": "boq",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": unused,
                "quantity.presence": "zero",
                "quantity.value": "0",
                "source.document_id": "doc-b",
                "source.worksheet": "boq",
            },
            {
                "anon_id": "anon-c",
                "catalog_key": unused,
                "quantity.presence": "present",
                "quantity.value": "12",
                "source.document_id": "doc-c1",
                "source.worksheet": "boq",
            },
            {
                "anon_id": "anon-c",
                "catalog_key": unused,
                "quantity.presence": "zero",
                "quantity.value": "0",
                "source.document_id": "doc-c2",
                "source.worksheet": "revised",
            },
        ]
    ).to_parquet(directory / "contracted_quantities.parquet", index=False)
    pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": unused,
                "amount.presence": "present",
                "amount.value": "80",
            },
            {
                "anon_id": "anon-a",
                "catalog_key": work,
                "amount.presence": "present",
                "amount.value": "50",
            },
        ]
    ).to_parquet(directory / "price_history.parquet", index=False)


def test_blank_or_zero_contracted_rows_do_not_count_as_work(tmp_path: Path) -> None:
    _tables(tmp_path)
    index = load_index(tmp_path, exclude_anon_id=None, holdout_anon_id=None)
    unused = next(item for item in index.items if item.catalog_key.startswith("ceramic"))
    paint = next(item for item in index.items if item.catalog_key.startswith("paint"))
    assert unused.project_count == 0
    assert unused.qty_median is None
    assert unused.description == "سيراميك"
    assert unused.rate_median == Decimal("80")
    assert paint.project_count == 2
    assert paint.qty_median == Decimal("15")
    for keys in index.project_keys.values():
        assert unused.catalog_key not in keys
    assert index.project_keys["anon-a"] == {paint.catalog_key}
