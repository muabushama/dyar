"""Room-level quantity learning on the 44 Pakistan drawing/QTO pairs. Not buildings."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from dyar_ai_engine.external.records import sha256_file

SOURCE_ID = "zenodo-24916857"
LICENSE = "CC-BY-4.0"
DOI = "10.5281/zenodo.24916857"
FEATURE_COLUMNS = (
    "wall_1",
    "wall_2",
    "door_deduction",
    "window_deduction",
)
TARGETS = {
    "plaster_m2": ("Ft To Meter Conversion", "FT To Meter Conversion"),
    "brick_quantity": ("Total Brick Quantity",),
    "cement_bags": ("Total Cement In Bags", "Total Cement Bags"),
}


def _first_quantity(rows: pd.DataFrame, names: tuple[str, ...]) -> float | None:
    hit = rows[rows["description_source"].isin(names)]
    if hit.empty:
        return None
    value = pd.to_numeric(hit["quantity"], errors="coerce").dropna()
    if value.empty:
        return None
    return float(value.iloc[0])


def room_table(pairs: pd.DataFrame, items: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for record in pairs.to_dict("records"):
        room = int(record["room"])
        project_id = f"room-{room}"
        room_items = items[items["project_id"] == project_id]
        wall_1 = _first_quantity(room_items, ("07-05-a-03 Wall 1", "Wall 1"))
        wall_2 = _first_quantity(room_items, ("Wall 2",))
        door = _first_quantity(room_items, ("D/D size of door", "D/D Of Doors"))
        window = _first_quantity(room_items, ("D/D size of window", "D/D Of Windows"))
        total = _first_quantity(room_items, ("Total Quantity", "Sum Of Walls"))
        after = _first_quantity(
            room_items, ("Total Quantity After D/D", "Total QuantityAfter D/D")
        )
        same = record.get("same_room_as")
        group = f"room-{min(room, int(same))}" if pd.notna(same) else project_id
        payload: dict[str, Any] = {
            "room": room,
            "project_id": project_id,
            "group_id": group,
            "drawing": record.get("drawing"),
            "workbook": record.get("workbook"),
            "wall_1": wall_1,
            "wall_2": wall_2,
            "door_deduction": door,
            "window_deduction": window,
            "total_quantity": total,
            "after_deduction": after,
        }
        for target, names in TARGETS.items():
            payload[target] = _first_quantity(room_items, names)
        rows.append(payload)
    return pd.DataFrame(rows)


def _room_split(groups: list[str], *, seed: int = 20270102) -> tuple[set[str], set[str]]:
    unique = sorted(set(groups))
    rng = np.random.default_rng(seed)
    order = list(unique)
    rng.shuffle(order)
    hold = max(1, int(round(0.3 * len(order))))
    test = set(order[:hold])
    train = set(order[hold:])
    if train & test:
        raise RuntimeError("room groups leaked across the split")
    return train, test


def train_pakistan_rooms(
    *,
    pairs_path: Path,
    items_path: Path,
    out_dir: Path,
) -> dict[str, Any]:
    pairs = pd.read_parquet(pairs_path)
    items = pd.read_parquet(items_path)
    table = room_table(pairs, items)
    usable = table.dropna(subset=[*FEATURE_COLUMNS, "plaster_m2"]).copy()
    train_groups, test_groups = _room_split(usable["group_id"].astype(str).tolist())
    train = usable[usable["group_id"].isin(train_groups)]
    test = usable[usable["group_id"].isin(test_groups)]

    models: dict[str, Any] = {}
    metrics: dict[str, Any] = {
        "source_id": SOURCE_ID,
        "license": LICENSE,
        "doi": DOI,
        "paired_room_examples": int(len(pairs)),
        "independent_buildings": "not_established",
        "unit": "room",
        "dyar_projects_added": 0,
        "drawing_rasters_in_bundle": False,
        "feature_origin": (
            "workbook dimension quantities already extracted from the paired QTO; "
            "PNG drawings are not in the checksummed bundle"
        ),
        "features": list(FEATURE_COLUMNS),
        "same_room_groups": sorted(
            {str(item) for item in table.loc[table["group_id"] != table["project_id"], "group_id"]}
        ),
        "train_rooms": int(len(train)),
        "held_out_rooms": int(len(test)),
        "targets": {},
    }
    for target in TARGETS:
        train_y = train.dropna(subset=[target])
        test_y = test.dropna(subset=[target])
        if len(train_y) < 8 or test_y.empty:
            metrics["targets"][target] = {"fitted": False, "reason": "too_few_labelled_rooms"}
            continue
        model = Pipeline(
            [
                ("scale", StandardScaler()),
                ("ridge", Ridge(alpha=1.0)),
            ]
        )
        model.fit(
            train_y.loc[:, list(FEATURE_COLUMNS)].to_numpy(dtype=float),
            train_y[target].to_numpy(dtype=float),
        )
        pred = model.predict(test_y.loc[:, list(FEATURE_COLUMNS)].to_numpy(dtype=float))
        truth = test_y[target].to_numpy(dtype=float)
        mae = float(mean_absolute_error(truth, pred))
        denom = np.maximum(np.abs(truth), 1e-6)
        mape = float(np.mean(np.abs(pred - truth) / denom))
        models[target] = model
        metrics["targets"][target] = {
            "fitted": True,
            "held_out_rooms": int(len(test_y)),
            "mae": round(mae, 6),
            "mape": round(mape, 6),
        }

    out_dir.mkdir(parents=True, exist_ok=True)
    model_path = out_dir / "pakistan_room_quantity.joblib"
    joblib.dump(
        {
            "models": models,
            "feature_columns": list(FEATURE_COLUMNS),
            "targets": list(TARGETS),
        },
        model_path,
    )
    metrics["artifact"] = str(model_path)
    metrics["sha256"] = sha256_file(model_path)
    (out_dir / "pakistan_room_quantity.metrics.json").write_text(
        json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    table.to_csv(out_dir / "pakistan_room_features.csv", index=False)
    return metrics
