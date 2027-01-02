#!/usr/bin/env python3
"""Convert a ResPlan pickle to JSONL. Run with a cleaned environment only.

This process must not inherit credentials. It refuses to start if DYAR_*,
GOOGLE_*, AWS_*, HUGGINGFACE_*, or OPENAI_* variables are present.
"""

from __future__ import annotations

import json
import os
import pickle
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path

FORBIDDEN_PREFIXES = (
    "DYAR_",
    "GOOGLE_",
    "AWS_",
    "HUGGINGFACE_",
    "HF_",
    "OPENAI_",
    "ANTHROPIC_",
    "AZURE_",
    "DATABASE_",
)

ROOM_KEYS = (
    "living",
    "bedroom",
    "bathroom",
    "kitchen",
    "balcony",
    "storage",
    "stair",
    "dining",
    "corridor",
    "entrance",
    "office",
    "laundry",
    "garage",
    "dressing",
    "void",
    "terrace",
    "room",
)
WALL_KEYS = ("wall", "walls")
OPENING_KEYS = (("door", "door"), ("window", "window"), ("front_door", "door"))


def _refuse_credentials() -> None:
    leaked = sorted(
        key
        for key in os.environ
        if key.startswith(FORBIDDEN_PREFIXES) or key in {"GOOGLE_SERVICE_ACCOUNT_JSON"}
    )
    if leaked:
        raise SystemExit("refusing to unpickle: credential-like env present: " + ", ".join(leaked))


def _dec(value: object, places: str = "0.0001") -> str | None:
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None
    if not number.is_finite():
        return None
    return format(number.quantize(Decimal(places)), "f")


def _geoms(value: object) -> list[object]:
    if value is None:
        return []
    geom_type = type(value).__name__
    if geom_type in {"Polygon", "LineString", "Point"}:
        return [] if getattr(value, "is_empty", False) else [value]
    if geom_type in {"MultiPolygon", "MultiLineString", "GeometryCollection"}:
        return [
            item for item in getattr(value, "geoms", ()) if not getattr(item, "is_empty", False)
        ]
    if isinstance(value, (list, tuple)):
        found: list[object] = []
        for item in value:
            found.extend(_geoms(item))
        return found
    return []


def _coords(geom: object) -> list[list[str]]:
    if type(geom).__name__ == "Polygon":
        ring = list(geom.exterior.coords)
    elif type(geom).__name__ == "LineString":
        ring = list(geom.coords)
    else:
        return []
    out: list[list[str]] = []
    for pair in ring:
        x = _dec(pair[0])
        y = _dec(pair[1])
        if x is None or y is None:
            return []
        out.append([x, y])
    return out


def _plan_row(plan: object, index: int, split: str | None) -> dict[str, object] | None:
    if not isinstance(plan, dict):
        return None
    rooms = []
    for key in ROOM_KEYS:
        for geom in _geoms(plan.get(key)):
            area = _dec(getattr(geom, "area", None), "0.0001")
            peri = _dec(getattr(geom, "length", None), "0.0001")
            coords = _coords(geom)
            if area is None and not coords:
                continue
            rooms.append(
                {
                    "kind": key,
                    "area_m2": area,
                    "perimeter_m": peri,
                    "vertex_count": max(len(coords) - 1, 0) if coords else None,
                }
            )
    walls = []
    for key in WALL_KEYS:
        for geom in _geoms(plan.get(key)):
            length = _dec(getattr(geom, "length", None), "0.0001")
            if length is None:
                continue
            walls.append({"kind": "wall", "length_m": length})
    openings = []
    for key, kind in OPENING_KEYS:
        for geom in _geoms(plan.get(key)):
            openings.append(
                {
                    "kind": kind,
                    "length_m": _dec(getattr(geom, "length", None), "0.0001"),
                }
            )
    plan_id = plan.get("id", plan.get("plan_id", index))
    return {
        "source": "resplan",
        "license": "CC-BY-4.0",
        "plan_id": str(plan_id),
        "split": split,
        "room_count": len(rooms),
        "wall_count": len(walls),
        "opening_count": len(openings),
        "floor_area_m2": _sum_text(item["area_m2"] for item in rooms),
        "wall_length_m": _sum_text(item["length_m"] for item in walls),
        "rooms": rooms,
        "walls": walls,
        "openings": openings,
    }


def _sum_text(values: object) -> str | None:
    total = Decimal("0")
    seen = False
    for item in values:  # type: ignore[assignment]
        if item in (None, ""):
            continue
        total += Decimal(str(item))
        seen = True
    return format(total.quantize(Decimal("0.0001")), "f") if seen else None


def main(argv: list[str] | None = None) -> int:
    _refuse_credentials()
    args = argv if argv is not None else sys.argv[1:]
    if len(args) < 2:
        print(
            "usage: convert_resplan_isolated.py ResPlan.pkl out.jsonl [split.json]", file=sys.stderr
        )
        return 2
    src = Path(args[0])
    dest = Path(args[1])
    splits: dict[str, str] = {}
    if len(args) >= 3 and Path(args[2]).is_file():
        payload = json.loads(Path(args[2]).read_text(encoding="utf-8"))
        for name in ("train", "val", "test", "augmented"):
            for item in payload.get(name) or ():
                splits[str(item)] = name
    with src.open("rb") as handle:
        data = pickle.load(handle)
    if not isinstance(data, list):
        raise SystemExit(f"unexpected ResPlan root type {type(data).__name__}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    with dest.open("w", encoding="utf-8") as out:
        for index in range(len(data)):
            plan = data[index]
            data[index] = None
            split = splits.get(str(index))
            if isinstance(plan, dict):
                if "balacony" in plan and "balcony" not in plan:
                    plan["balcony"] = plan.pop("balacony")
                split = split or splits.get(str(plan.get("id") or plan.get("plan_id") or ""))
            row = _plan_row(plan, index, split)
            if row is None:
                continue
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            written += 1
    print(json.dumps({"plans": written, "pickle_unused_after_convert": True}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
