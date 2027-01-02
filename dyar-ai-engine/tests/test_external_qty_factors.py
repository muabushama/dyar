"""External quantity factors stay off DYAR rates and do not invent a drawing size."""

from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.evaluation.strategies import builtin_experiments
from dyar_ai_engine.mvp.billed_rates import apply_billed_rates, load_billed_medians
from dyar_ai_engine.mvp.drawing_qty import DrawingFeatures
from dyar_ai_engine.mvp.external_qty import quantity_from_external
from dyar_ai_engine.mvp.retrieve import HistoricalIndex, HistoricalItem


def test_protocol_letters_d_e_f_stay_unavailable() -> None:
    experiments = builtin_experiments()
    assert experiments["D"].factory is None
    assert experiments["E"].factory is None
    assert experiments["F"].factory is None
    assert experiments["ext_qty"].factory is not None
    assert experiments["finance_median"].factory is not None
    assert experiments["owner_hybrid"].factory is not None


def test_wall_factor_needs_a_measured_floor() -> None:
    item = HistoricalItem(
        catalog_key="paint|nospec|m2|d:aaa",
        description="دهان",
        family="paint",
        unit="m2",
        project_count=2,
        qty_median=Decimal("20"),
        rate_median=Decimal("50"),
        material_median=None,
        labor_median=None,
    )
    missing = quantity_from_external(item, DrawingFeatures(), {"wall_to_floor": "2.5"})
    assert missing is None
    drawn = quantity_from_external(
        item,
        DrawingFeatures(floor_area_m2=Decimal("10")),
        {"wall_to_floor": "2.5", "wall_source": "swiss-dwellings"},
    )
    assert drawn == (Decimal("25.00"), "external_wall_to_floor source=swiss-dwellings")


def test_billed_rate_fills_only_a_missing_median(tmp_path: Path) -> None:
    catalog = pd.DataFrame(
        [
            {
                "catalog_key": "paint|nospec|m2|d:aaa",
                "description_normalized": "دهان حوائط",
                "unit": "m2",
            }
        ]
    )
    finance = tmp_path / "finance"
    finance.mkdir()
    pd.DataFrame(
        [
            {
                "anon_id": "anon-train",
                "description_normalized": "دهان حوائط",
                "unit": "m2",
                "unit_rate": "80",
                "training_eligible": True,
            }
        ]
    ).to_parquet(finance / "billed_rates.parquet", index=False)
    billed = load_billed_medians(tmp_path, catalog)
    missing = HistoricalItem(
        catalog_key="paint|nospec|m2|d:aaa",
        description="دهان حوائط",
        family="paint",
        unit="m2",
        project_count=1,
        qty_median=Decimal("10"),
        rate_median=None,
        material_median=None,
        labor_median=None,
    )
    priced = HistoricalItem(
        catalog_key="paint|nospec|m2|d:aaa",
        description="دهان حوائط",
        family="paint",
        unit="m2",
        project_count=1,
        qty_median=Decimal("10"),
        rate_median=Decimal("50"),
        material_median=None,
        labor_median=None,
    )
    filled = apply_billed_rates(
        HistoricalIndex(items=[missing], project_families={}, project_keys={}, n_projects=1),
        billed,
    )
    kept = apply_billed_rates(
        HistoricalIndex(items=[priced], project_families={}, project_keys={}, n_projects=1),
        billed,
    )
    assert filled.items[0].rate_median == Decimal("80.0000")
    assert kept.items[0].rate_median == Decimal("50")
