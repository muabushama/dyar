"""Stream Swiss Dwellings geometries to parquet without holding every row."""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

from dyar_ai_engine.external.swiss_dwellings import (
    ROOM_TYPES,
    _opening_row,
    _room_row,
    _wall_row,
    building_split,
)
from dyar_ai_engine.external.wkt import parse_polygon

SOURCE_ID = "zenodo-7788422"


def export_swiss_dwellings(geometries_csv: Path, out_dir: Path) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    writers: dict[str, pq.ParquetWriter | None] = {
        "rooms": None,
        "openings": None,
        "walls": None,
    }
    buffers: dict[str, list[dict[str, Any]]] = {"rooms": [], "openings": [], "walls": []}
    counts = {"rooms": 0, "openings": 0, "walls": 0}
    buildings: set[str] = set()
    plans: set[tuple[str, str]] = set()
    chosen_floor: dict[tuple[str, str], str] = {}
    skipped = {"invalid_polygon": 0, "non_residential": 0, "repeat_plan_floor": 0}
    split_rooms = {"train": 0, "val": 0, "test": 0}

    def flush(kind: str, *, force: bool = False) -> None:
        if not buffers[kind] or (len(buffers[kind]) < 20000 and not force):
            return
        table = pa.Table.from_pylist(buffers[kind])
        path = out_dir / f"{kind}.parquet"
        if writers[kind] is None:
            writers[kind] = pq.ParquetWriter(path, table.schema, compression="zstd")
        writers[kind].write_table(table)
        counts[kind] += len(buffers[kind])
        buffers[kind] = []

    with Path(geometries_csv).open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            building_id = str(row["building_id"])
            buildings.add(building_id)
            if row.get("unit_usage") != "RESIDENTIAL":
                skipped["non_residential"] += 1
                continue
            plan_key = (building_id, str(row["plan_id"]))
            floor_id = str(row["floor_id"])
            chosen_floor.setdefault(plan_key, floor_id)
            if floor_id != chosen_floor[plan_key]:
                skipped["repeat_plan_floor"] += 1
                continue
            plans.add(plan_key)
            points = parse_polygon(row.get("geometry") or "")
            if points is None:
                skipped["invalid_polygon"] += 1
                continue
            common = {
                "source_id": SOURCE_ID,
                "source_building_id": building_id,
                "source_site_id": str(row["site_id"]),
                "source_plan_id": str(row["plan_id"]),
                "source_floor_id": floor_id,
                "source_apartment_id": str(row.get("apartment_id") or ""),
                "source_unit_id": str(row.get("unit_id") or ""),
                "unit_usage": row.get("unit_usage") or "",
                "split": building_split(building_id),
                "units": "m",
                "license": "CC-BY-4.0",
                "attribution_doi": "10.5281/zenodo.7788422",
                "label_status": "actual",
            }
            if row["entity_type"] == "area" and row["entity_subtype"] in ROOM_TYPES:
                item = _room_row(row, points, common)
                buffers["rooms"].append(item)
                split_rooms[item["split"]] += 1
                flush("rooms")
            elif row["entity_type"] == "opening":
                buffers["openings"].append(_opening_row(row, points, common))
                flush("openings")
            elif row["entity_type"] == "separator" and row["entity_subtype"] == "WALL":
                buffers["walls"].append(_wall_row(row, points, common))
                flush("walls")

    for kind in buffers:
        flush(kind, force=True)
        if writers[kind] is not None:
            writers[kind].close()
    return {
        "independent_buildings": len(buildings),
        "unique_residential_plans": len(plans),
        "counts": counts,
        "split_rooms": split_rooms,
        "skipped": skipped,
        "paths": {kind: str(out_dir / f"{kind}.parquet") for kind in counts},
    }
