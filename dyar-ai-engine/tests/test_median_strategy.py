"""v1sel_median uses V1 items. The median is the fallback when no drawing quantity exists."""

from decimal import Decimal
from pathlib import Path

import pandas as pd
from pypdf import PdfWriter

from dyar_ai_engine.mvp.predict import run_predict


def _tables(root: Path) -> None:
    directory = root / "etl" / "v2"
    directory.mkdir(parents=True)
    key = "paint|nospec|m2|d:aaa"
    pd.DataFrame(
        [
            {
                "catalog_key": key,
                "family": "paint",
                "spec": "",
                "description_normalized": "دهان حوائط",
                "unit": "m2",
                "match_status": "unmatched",
            }
        ]
    ).to_parquet(directory / "boq_catalog.parquet", index=False)
    pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": key,
                "quantity.presence": "present",
                "quantity.value": "10",
            },
            {
                "anon_id": "anon-b",
                "catalog_key": key,
                "quantity.presence": "present",
                "quantity.value": "20",
            },
            {
                "anon_id": "anon-target",
                "catalog_key": key,
                "quantity.presence": "present",
                "quantity.value": "99",
            },
        ]
    ).to_parquet(directory / "contracted_quantities.parquet", index=False)
    pd.DataFrame(
        [
            {
                "anon_id": "anon-a",
                "catalog_key": key,
                "amount.presence": "present",
                "amount.value": "50",
            }
        ]
    ).to_parquet(directory / "price_history.parquet", index=False)


def _blank_pdf(path: Path) -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    with path.open("wb") as handle:
        writer.write(handle)


def test_median_ignores_area_and_the_left_out_project(tmp_path: Path) -> None:
    _tables(tmp_path)
    drawing = tmp_path / "plan.pdf"
    _blank_pdf(drawing)
    info = tmp_path / "info.txt"
    info.write_text("مساحة داخلية 80 م2", encoding="utf-8")
    run = run_predict(
        artifact_root=tmp_path,
        drawing=drawing,
        design=None,
        info=info,
        exclude_anon_id="anon-target",
        holdout_anon_id="anon-hold",
        pipeline="v1sel_median",
        emit_excel=False,
    )
    line = next(item for item in run.result.lines if item.item_code.startswith("paint"))
    assert line.quantity == Decimal("15")
    assert line.quantity_method == "historical_retrieval"
    assert any("historical_median" in note for note in line.evidence)
    assert run.result.pipeline == "v1sel_median"
