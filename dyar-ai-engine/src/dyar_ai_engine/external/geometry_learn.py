"""Fit Swiss Dwellings geometry components. Grouped by building. Not a DYAR BOQ model."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.metrics import accuracy_score, f1_score, mean_absolute_error

from dyar_ai_engine.evaluation.guards import check_group_split
from dyar_ai_engine.external.records import sha256_file

SOURCE_ID = "zenodo-7788422"
LICENSE = "CC-BY-4.0"
DOI = "10.5281/zenodo.7788422"
FEATURE_COLUMNS = (
    "area_m2",
    "perimeter_m",
    "vertex_count",
    "height_m",
    "compactness",
    "aspect_proxy",
    "floor_room_count",
    "floor_door_count",
    "floor_window_count",
    "floor_mean_wall_m",
    "apartment_room_count",
)


def _num(series: pd.Series) -> pd.Series:
    return pd.to_numeric(series, errors="coerce")


def attach_geometry_features(
    rooms: pd.DataFrame, walls: pd.DataFrame, openings: pd.DataFrame
) -> pd.DataFrame:
    """Room-level features plus floor counts. Labels stay off the feature list."""
    frame = rooms.copy()
    frame["area_m2"] = _num(frame["engine_area_m2"])
    frame["perimeter_m"] = _num(frame["engine_perimeter_m"])
    frame["vertex_count"] = _num(frame["vertex_count"])
    frame["height_m"] = _num(frame["height_m"])
    peri = frame["perimeter_m"].clip(lower=1e-6)
    area = frame["area_m2"].clip(lower=1e-6)
    frame["compactness"] = (4.0 * np.pi * area) / (peri * peri)
    frame["aspect_proxy"] = (peri * peri) / area

    floor_keys = ["source_building_id", "source_floor_id"]
    apt_keys = ["source_building_id", "source_apartment_id"]
    room_floor = frame.groupby(floor_keys, dropna=False).size().rename("floor_room_count")
    room_apt = frame.groupby(apt_keys, dropna=False).size().rename("apartment_room_count")
    frame = frame.merge(room_floor, on=floor_keys, how="left")
    frame = frame.merge(room_apt, on=apt_keys, how="left")

    doors = (
        openings[openings["kind"] == "door"]
        .groupby(floor_keys, dropna=False)
        .size()
        .rename("floor_door_count")
    )
    windows = (
        openings[openings["kind"] == "window"]
        .groupby(floor_keys, dropna=False)
        .size()
        .rename("floor_window_count")
    )
    wall_len = walls.copy()
    wall_len["length_m"] = _num(wall_len["length_m"])
    mean_wall = (
        wall_len.groupby(floor_keys, dropna=False)["length_m"].mean().rename("floor_mean_wall_m")
    )
    frame = frame.merge(doors, on=floor_keys, how="left")
    frame = frame.merge(windows, on=floor_keys, how="left")
    frame = frame.merge(mean_wall, on=floor_keys, how="left")
    for column in (
        "floor_door_count",
        "floor_window_count",
        "floor_mean_wall_m",
        "floor_room_count",
        "apartment_room_count",
    ):
        frame[column] = frame[column].fillna(0.0)
    return frame


def _split_frames(frame: pd.DataFrame) -> dict[str, pd.DataFrame]:
    if "split" not in frame.columns:
        raise ValueError("Swiss Dwellings rooms table has no published split")
    parts = {name: frame[frame["split"] == name].copy() for name in ("train", "val", "test")}
    check_group_split(parts["train"]["source_building_id"], parts["val"]["source_building_id"])
    check_group_split(parts["train"]["source_building_id"], parts["test"]["source_building_id"])
    check_group_split(parts["val"]["source_building_id"], parts["test"]["source_building_id"])
    return parts


def _xy(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    clean = frame.dropna(subset=[*FEATURE_COLUMNS, "room_type"])
    return clean.loc[:, list(FEATURE_COLUMNS)].to_numpy(dtype=float), clean["room_type"].to_numpy()


def _classify_metrics(model: Any, frame: pd.DataFrame) -> dict[str, object]:
    clean = frame.dropna(subset=[*FEATURE_COLUMNS, "room_type"])
    pred = model.predict(clean.loc[:, list(FEATURE_COLUMNS)].to_numpy(dtype=float))
    truth = clean["room_type"].to_numpy()
    return {
        "rooms": int(len(clean)),
        "buildings": int(clean["source_building_id"].nunique()),
        "accuracy": round(float(accuracy_score(truth, pred)), 6),
        "macro_f1": round(float(f1_score(truth, pred, average="macro", zero_division=0)), 6),
    }


def train_swiss_geometry(
    *,
    rooms_path: Path,
    walls_path: Path,
    openings_path: Path,
    out_dir: Path,
) -> dict[str, Any]:
    rooms = pd.read_parquet(rooms_path)
    walls = pd.read_parquet(walls_path)
    openings = pd.read_parquet(openings_path)
    featured = attach_geometry_features(rooms, walls, openings)
    parts = _split_frames(featured)

    x_train, y_train = _xy(parts["train"])
    room_type = HistGradientBoostingClassifier(
        max_depth=6,
        learning_rate=0.08,
        max_iter=120,
        random_state=20270102,
    )
    room_type.fit(x_train, y_train)

    peri_train = parts["train"].dropna(subset=[*FEATURE_COLUMNS, "perimeter_m"])
    peri_features = [name for name in FEATURE_COLUMNS if name != "perimeter_m"]
    perimeter = HistGradientBoostingRegressor(
        max_depth=6,
        learning_rate=0.08,
        max_iter=120,
        random_state=20270102,
    )
    perimeter.fit(
        peri_train.loc[:, peri_features].to_numpy(dtype=float),
        peri_train["perimeter_m"].to_numpy(dtype=float),
    )

    def _peri_mae(split: pd.DataFrame) -> dict[str, object]:
        clean = split.dropna(subset=[*peri_features, "perimeter_m"])
        pred = perimeter.predict(clean.loc[:, peri_features].to_numpy(dtype=float))
        return {
            "rooms": int(len(clean)),
            "mae_m": round(float(mean_absolute_error(clean["perimeter_m"], pred)), 6),
        }

    out_dir.mkdir(parents=True, exist_ok=True)
    model_path = out_dir / "swiss_geometry.joblib"
    payload = {
        "room_type": room_type,
        "perimeter": perimeter,
        "feature_columns": list(FEATURE_COLUMNS),
        "perimeter_feature_columns": peri_features,
        "classes": [str(item) for item in room_type.classes_],
    }
    joblib.dump(payload, model_path)

    metrics = {
        "source_id": SOURCE_ID,
        "license": LICENSE,
        "doi": DOI,
        "task": "room_type_and_perimeter_from_geometry",
        "not_a_dyar_boq_model": True,
        "split": "published_building_split",
        "group": "source_building_id",
        "features": list(FEATURE_COLUMNS),
        "perimeter_features": peri_features,
        "independent_buildings": int(featured["source_building_id"].nunique()),
        "rooms": int(len(featured)),
        "train": _classify_metrics(room_type, parts["train"]),
        "val": _classify_metrics(room_type, parts["val"]),
        "test": _classify_metrics(room_type, parts["test"]),
        "perimeter_val": _peri_mae(parts["val"]),
        "perimeter_test": _peri_mae(parts["test"]),
        "artifact": str(model_path),
        "sha256": sha256_file(model_path),
        "cubicasa_used": False,
        "dyar_projects_added": 0,
    }
    (out_dir / "swiss_geometry.metrics.json").write_text(
        json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return metrics
