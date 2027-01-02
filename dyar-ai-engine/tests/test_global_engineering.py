from __future__ import annotations

import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.drawing.written import room_kind, written_heights
from dyar_ai_engine.evaluation.letters import report_letters
from dyar_ai_engine.evaluation.strategies import builtin_experiments
from dyar_ai_engine.external.acquire import verify_license_text
from dyar_ai_engine.external.factors import (
    combine_qty_factors,
    ratios_from_gni,
    ratios_from_resplan,
)
from dyar_ai_engine.external.large_ifc import inspect_record
from dyar_ai_engine.external.mlstruct import ingest_mlstruct
from dyar_ai_engine.external.resplan import normalize_resplan
from dyar_ai_engine.mvp.excel_out import BANNER
from dyar_ai_engine.pricing.book import PriceBook
from dyar_ai_engine.pricing.egypt import (
    build_egyptian_book,
    ingest_capmas_parquet,
    ingest_dyar_history,
)


def test_protocol_letters_d_e_f_stay_unavailable() -> None:
    experiments = builtin_experiments()
    assert experiments["D"].factory is None
    assert experiments["E"].factory is None
    assert experiments["F"].factory is None


def test_resplan_jsonl_is_not_a_dyar_project(tmp_path: Path) -> None:
    jsonl = tmp_path / "plans.jsonl"
    jsonl.write_text(
        json.dumps(
            {
                "plan_id": "p1",
                "split": "train",
                "rooms": [
                    {"kind": "bedroom", "area_m2": "12.5", "perimeter_m": "14.2", "vertex_count": 5}
                ],
                "walls": [{"kind": "wall", "length_m": "14.2"}],
                "openings": [{"kind": "door", "length_m": "0.9"}],
            }
        )
        + "\n",
        encoding="utf-8",
    )
    payload = normalize_resplan(jsonl)
    assert payload["independent_plans"] == 1
    assert payload["independent_projects"] == 0
    assert payload["rooms"][0]["area_m2"] == "12.5"


def test_license_token_must_be_present(tmp_path: Path) -> None:
    path = tmp_path / "LICENSE.txt"
    path.write_text("Creative Commons Attribution 4.0 International\n", encoding="utf-8")
    assert verify_license_text(path, "Creative Commons Attribution 4.0")
    path.write_text("All rights reserved\n", encoding="utf-8")
    assert verify_license_text(path, "Creative Commons Attribution 4.0") is False


def test_large_ifc_embargo_is_not_available(tmp_path: Path) -> None:
    record = {
        "files": [],
        "metadata": {
            "access_right": "embargoed",
            "embargo_date": "2027-02-15",
            "license": {"id": "cc-by-4.0"},
        },
    }
    path = tmp_path / "record.json"
    path.write_text(json.dumps(record), encoding="utf-8")
    summary = inspect_record(path, today=date(2027, 1, 2))
    assert summary["available"] is False
    assert summary["status"] == "embargoed"
    assert summary["independent_projects"] == 0


def test_mlstruct_stays_blocked(tmp_path: Path) -> None:
    summary = ingest_mlstruct(tmp_path / "raw", tmp_path / "out")
    assert summary["downloaded"] is False
    assert summary["independent_projects"] == 0


def test_capmas_rows_are_egp_material_only(tmp_path: Path) -> None:
    frame = pd.DataFrame(
        [
            {
                "indicator_id": "4246",
                "value": "320.50",
                "year": 2026,
                "month": 3,
                "filter_id": "1",
            },
            {
                "indicator_id": "9999",
                "value": "1",
                "year": 2026,
                "month": 3,
                "filter_id": "2",
            },
        ]
    )
    parquet = tmp_path / "capmas.parquet"
    frame.to_parquet(parquet, index=False)
    book = PriceBook(tmp_path / "book.sqlite")
    report = ingest_capmas_parquet(
        parquet, book, actor="test", source_uri="capmas://publication/72"
    )
    assert report["inserted"] == 1
    assert report["fx_conversion"] is False
    quoted = book.fetch_approved(
        item_code="CAPMAS-4246-ceramic_tile",
        spec=None,
        equivalent_spec=None,
        unit="m2",
        as_of=date(2026, 3, 1),
        require_catalog=True,
    )
    assert quoted[0].material_cost == Decimal("320.50")
    assert quoted[0].selling_rate is None
    assert quoted[0].currency == "EGP"
    book.close()


def test_dyar_history_skips_holdout(tmp_path: Path) -> None:
    frame = pd.DataFrame(
        [
            {
                "price_id": "p1",
                "anon_id": "anon-dev",
                "catalog_key": "paint|nospec|m2|d:abc",
                "currency": "EGP",
                "split": "development",
                "amount.value": "55.00",
            },
            {
                "price_id": "p2",
                "anon_id": "anon-hold",
                "catalog_key": "paint|nospec|m2|d:def",
                "currency": "EGP",
                "split": "holdout",
                "amount.value": "99.00",
            },
        ]
    )
    parquet = tmp_path / "prices.parquet"
    frame.to_parquet(parquet, index=False)
    book = PriceBook(tmp_path / "book.sqlite")
    report = ingest_dyar_history(
        parquet,
        book,
        holdout_id="anon-hold",
        actor="test",
        source_uri="dyar://etl/v3/price_history",
    )
    assert report["inserted"] == 1
    assert report["holdout_used"] is False
    assert report["current_market"] is False
    book.close()


def test_egyptian_book_refuses_fx(tmp_path: Path) -> None:
    capmas = pd.DataFrame(
        [{"indicator_id": "4246", "value": "10.00", "year": 2026, "month": 1, "filter_id": "1"}]
    )
    capmas.to_parquet(tmp_path / "capmas.parquet", index=False)
    history = pd.DataFrame(
        [
            {
                "price_id": "p1",
                "anon_id": "anon-dev",
                "catalog_key": "paint|nospec|m2|d:abc",
                "currency": "USD",
                "split": "development",
                "amount.value": "3.00",
            }
        ]
    )
    history.to_parquet(tmp_path / "hist.parquet", index=False)
    summary = build_egyptian_book(
        book_path=tmp_path / "egypt-v1.sqlite",
        capmas_parquet=tmp_path / "capmas.parquet",
        dyar_history=tmp_path / "hist.parquet",
        holdout_id="anon-hold",
        manifest_path=tmp_path / "manifest.json",
    )
    assert summary["coverage"]["foreign_rates_converted_to_egp"] is False
    assert summary["invented_market"] is False
    usd = [item for item in summary["sources"] if item["source"] == "dyar-development-history"][0]
    assert usd["inserted"] == 0


def test_gni_floor_area_uses_extruded_polygon() -> None:
    from dyar_ai_engine.external.gni import summarize_building

    extracted = {
        "building_id": "b1",
        "skipped": None,
        "spaces": [
            {
                "published_area_m2": None,
                "polygon_m": [["0", "0"], ["4", "0"], ["4", "3"], ["0", "3"]],
            }
        ],
        "walls": [
            {
                "published_net_area_m2": "36",
                "length_m": None,
                "height_m": None,
                "openings": [],
            }
        ],
    }
    row = summarize_building(extracted)
    assert row["floor_area_m2"] == "12"
    assert row["wall_to_floor"] == "3"


def test_gni_wall_to_floor_median() -> None:
    buildings = pd.DataFrame(
        [
            {"wall_to_floor": "3.2"},
            {"wall_to_floor": "3.8"},
            {"wall_to_floor": "3.4"},
        ]
    )
    report = ratios_from_gni(buildings)
    assert report["n_ratio"] == 3
    assert report["wall_to_floor"] == "3.4"


def test_resplan_ratio_needs_positive_floor() -> None:
    rooms = pd.DataFrame(
        [
            {"source_building_id": "p1", "area_m2": "10"},
            {"source_building_id": "p1", "area_m2": "5"},
        ]
    )
    walls = pd.DataFrame([{"source_building_id": "p1", "length_m": "30"}])
    report = ratios_from_resplan(rooms, walls)
    assert report["n_plans"] == 1
    assert report["wall_length_per_floor_m_per_m2"] == "2"


def test_factors_are_not_promoted() -> None:
    payload = combine_qty_factors(
        swiss_existing={"wall_to_floor": "3.82", "wall_source": "swiss"},
        resplan={"n_plans": 2, "wall_length_per_floor_m_per_m2": "1.1"},
        gni={"n_buildings": 3, "n_ratio": 3, "wall_to_floor": "3.40"},
    )
    assert payload["promoted"] is False
    assert payload["foreign_rates_converted_to_egp"] is False
    assert payload["wall_to_floor"] == "3.4"


def test_written_room_taxonomy_and_heights() -> None:
    assert room_kind("DINING") == "dining"
    assert room_kind("مخزن") == "storage"
    assert room_kind("Scale") is None
    assert written_heights("ارتفاع 2.70") == [Decimal("2.70")]
    assert written_heights("height 0.4") == []


def test_eval_letters_do_not_invent_metrics(tmp_path: Path) -> None:
    payload = report_letters(artifact_root=tmp_path)
    assert payload["letters"]["D"]["available"] is False
    assert payload["letters"]["E"]["available"] is False
    assert payload["letters"]["F"]["available"] is False
    assert payload["ninth_project_trained"] is False
    assert payload["baseline"]["required_f1"] == 0.5724
    assert payload["blind_historical_f1"] == 0.5641


def test_forecast_banner() -> None:
    assert BANNER == "مستخلص متوقع — غير معتمد للصرف"


def test_isolated_converter_refuses_credentials(tmp_path: Path) -> None:
    import os
    import pickle
    import subprocess
    import sys

    script = Path(__file__).resolve().parents[1] / "scripts" / "convert_resplan_isolated.py"
    src = tmp_path / "ResPlan.pkl"
    src.write_bytes(pickle.dumps([{"id": "1"}]))
    env = {
        "PATH": os.environ.get("PATH", "/usr/bin"),
        "HOME": str(tmp_path),
        "PYTHONNOUSERSITE": "1",
        "GOOGLE_SERVICE_ACCOUNT_JSON": "{}",
    }
    refused = subprocess.run(
        [sys.executable, str(script), str(src), str(tmp_path / "out.jsonl")],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert refused.returncode != 0
    assert "credential" in (refused.stderr + refused.stdout)
    clean = subprocess.run(
        [sys.executable, str(script), str(src), str(tmp_path / "out.jsonl")],
        env={
            "PATH": os.environ.get("PATH", "/usr/bin"),
            "HOME": str(tmp_path),
            "PYTHONNOUSERSITE": "1",
        },
        capture_output=True,
        text=True,
        check=False,
    )
    assert clean.returncode == 0
    assert (tmp_path / "out.jsonl").is_file()
