"""Normalize converted ResPlan JSONL. Never loads pickle."""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path
from typing import Any

from dyar_ai_engine.external.records import write_json, write_table

SOURCE_ID = "resplan"
LICENSE = "CC-BY-4.0"
DOI = "https://github.com/m-agour/ResPlan"


def load_resplan_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    with Path(path).open(encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def normalize_resplan(jsonl: Path) -> dict[str, Any]:
    plans = load_resplan_jsonl(jsonl)
    rooms: list[dict[str, Any]] = []
    openings: list[dict[str, Any]] = []
    walls: list[dict[str, Any]] = []
    splits = {"train": 0, "val": 0, "test": 0, "augmented": 0, "unspecified": 0}
    for plan in plans:
        plan_id = str(plan["plan_id"])
        split = str(plan.get("split") or "unspecified")
        splits[split] = splits.get(split, 0) + 1
        for index, room in enumerate(plan.get("rooms") or ()):
            rooms.append(
                {
                    "source": SOURCE_ID,
                    "license": LICENSE,
                    "source_building_id": plan_id,
                    "source_floor_id": plan_id,
                    "room_id": f"{plan_id}:r{index}",
                    "kind": room.get("kind"),
                    "area_m2": room.get("area_m2"),
                    "perimeter_m": room.get("perimeter_m"),
                    "vertex_count": room.get("vertex_count"),
                    "split": split,
                    "label_status": "actual",
                }
            )
        for index, wall in enumerate(plan.get("walls") or ()):
            walls.append(
                {
                    "source": SOURCE_ID,
                    "source_building_id": plan_id,
                    "source_floor_id": plan_id,
                    "wall_id": f"{plan_id}:w{index}",
                    "length_m": wall.get("length_m"),
                    "split": split,
                }
            )
        for index, opening in enumerate(plan.get("openings") or ()):
            openings.append(
                {
                    "source": SOURCE_ID,
                    "source_building_id": plan_id,
                    "source_floor_id": plan_id,
                    "opening_id": f"{plan_id}:o{index}",
                    "kind": opening.get("kind"),
                    "split": split,
                }
            )
    return {
        "source": SOURCE_ID,
        "license": LICENSE,
        "independent_plans": len(plans),
        "independent_projects": 0,
        "rooms": rooms,
        "walls": walls,
        "openings": openings,
        "splits": splits,
        "note": "Plans are residential layouts, not DYAR projects.",
    }


def write_resplan_tables(payload: dict[str, Any], dest: Path) -> dict[str, Any]:
    dest.mkdir(parents=True, exist_ok=True)
    written = {
        "rooms": write_table(payload["rooms"], dest / "rooms"),
        "walls": write_table(payload["walls"], dest / "walls"),
        "openings": write_table(payload["openings"], dest / "openings"),
    }
    summary = {
        "source": SOURCE_ID,
        "license": LICENSE,
        "independent_plans": payload["independent_plans"],
        "independent_projects": 0,
        "room_rows": written["rooms"]["rows"],
        "wall_rows": written["walls"]["rows"],
        "opening_rows": written["openings"]["rows"],
        "splits": payload["splits"],
        "files": written,
    }
    write_json(summary, dest / "summary.json")
    return summary


def compactness_ok(area_m2: str | None, perimeter_m: str | None) -> bool:
    if not area_m2 or not perimeter_m:
        return False
    area = Decimal(area_m2)
    peri = Decimal(perimeter_m)
    if area <= 0 or peri <= 0:
        return False
    value = (Decimal("12.5663706144") * area) / (peri * peri)
    return Decimal("0.28") <= value <= Decimal("0.98")
