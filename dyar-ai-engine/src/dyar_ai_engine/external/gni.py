"""Extract measured spaces and walls from GNI BIM IFC files."""

from __future__ import annotations

import shutil
from decimal import Decimal
from pathlib import Path
from typing import Any
from zipfile import ZipFile

from dyar_ai_engine.external.ifc_quantities import read_spaces, read_walls
from dyar_ai_engine.external.records import decimal_text, write_json, write_table

SOURCE_ID = "gni-bim"
LICENSE = "CC-BY-4.0"
DOI = "10.5281/zenodo.19722012"
MAX_IFC_BYTES = 40 * 1024 * 1024


def extract_zip(zip_path: Path, dest: Path) -> list[Path]:
    dest.mkdir(parents=True, exist_ok=True)
    files: list[Path] = []
    with ZipFile(zip_path) as archive:
        for info in archive.infolist():
            if info.is_dir() or not info.filename.lower().endswith(".ifc"):
                continue
            stem = f"{zip_path.stem}__{info.filename.replace('/', '__')}"
            target = dest / stem
            if not target.exists():
                with archive.open(info) as src, target.open("wb") as out:
                    shutil.copyfileobj(src, out, length=1 << 20)
            files.append(target)
    return files


def extract_ifc_file(path: Path) -> dict[str, Any]:
    building_id = path.stem
    if path.stat().st_size > MAX_IFC_BYTES:
        return {
            "building_id": building_id,
            "skipped": "too_large",
            "bytes": path.stat().st_size,
            "spaces": [],
            "walls": [],
        }
    try:
        spaces = read_spaces(path, building_id=building_id)
        walls = read_walls(path, building_id=building_id)
    except Exception as exc:  # noqa: BLE001
        return {
            "building_id": building_id,
            "skipped": f"parse_error:{type(exc).__name__}",
            "bytes": path.stat().st_size,
            "spaces": [],
            "walls": [],
        }
    return {
        "building_id": building_id,
        "skipped": None,
        "bytes": path.stat().st_size,
        "spaces": spaces,
        "walls": walls,
    }


def _polygon_area(polygon: object) -> Decimal | None:
    if not isinstance(polygon, list) or len(polygon) < 3:
        return None
    points: list[tuple[Decimal, Decimal]] = []
    for point in polygon:
        if not isinstance(point, (list, tuple)) or len(point) < 2:
            return None
        if point[0] in (None, "") or point[1] in (None, ""):
            return None
        points.append((Decimal(str(point[0])), Decimal(str(point[1]))))
    if points[0] != points[-1]:
        points.append(points[0])
    acc = Decimal("0")
    for (x1, y1), (x2, y2) in zip(points, points[1:], strict=False):
        acc += x1 * y2 - x2 * y1
    area = abs(acc) / Decimal(2)
    return area if area > 0 else None


def _floor_area(spaces: list[dict[str, Any]]) -> Decimal | None:
    total = Decimal("0")
    seen = False
    for space in spaces:
        area = space.get("published_area_m2")
        if area in (None, ""):
            area = _polygon_area(space.get("polygon_m"))
        if area in (None, ""):
            continue
        total += Decimal(str(area))
        seen = True
    return total if seen else None


def _wall_area(walls: list[dict[str, Any]]) -> Decimal | None:
    total = Decimal("0")
    seen = False
    for wall in walls:
        area = wall.get("published_net_area_m2")
        if area in (None, ""):
            length, height = wall.get("length_m"), wall.get("height_m")
            if length in (None, "") or height in (None, ""):
                continue
            area = Decimal(str(length)) * Decimal(str(height))
        total += Decimal(str(area))
        seen = True
    return total if seen else None


def summarize_building(extracted: dict[str, Any]) -> dict[str, Any]:
    spaces = extracted["spaces"]
    walls = extracted["walls"]
    floor = _floor_area(spaces)
    wall = _wall_area(walls)
    ratio = None
    if floor is not None and wall is not None and floor > 0:
        ratio = decimal_text(wall / floor)
    doors = sum(
        1
        for wall in walls
        for opening in wall.get("openings") or ()
        if opening.get("kind") == "door"
    )
    windows = sum(
        1
        for wall in walls
        for opening in wall.get("openings") or ()
        if opening.get("kind") == "window"
    )
    return {
        "source": SOURCE_ID,
        "license": LICENSE,
        "source_building_id": extracted["building_id"],
        "skipped": extracted["skipped"],
        "space_count": len(spaces),
        "wall_count": len(walls),
        "door_count": doors,
        "window_count": windows,
        "floor_area_m2": decimal_text(floor) if floor is not None else None,
        "wall_area_m2": decimal_text(wall) if wall is not None else None,
        "wall_to_floor": ratio,
        "label_status": "unresolved" if extracted["skipped"] else "actual",
    }


def ingest_gni(raw_dir: Path, dest: Path) -> dict[str, Any]:
    extracted_dir = dest / "ifc"
    buildings: list[dict[str, Any]] = []
    skipped = 0
    parsed = 0
    for zip_path in sorted(Path(raw_dir).glob("*.zip")):
        for ifc in extract_zip(zip_path, extracted_dir):
            extracted = extract_ifc_file(ifc)
            row = summarize_building(extracted)
            buildings.append(row)
            if row["skipped"]:
                skipped += 1
            else:
                parsed += 1
    dest.mkdir(parents=True, exist_ok=True)
    tables = write_table(buildings, dest / "buildings")
    usable = [row for row in buildings if row["wall_to_floor"] is not None]
    summary = {
        "source": SOURCE_ID,
        "license": LICENSE,
        "doi": DOI,
        "independent_ifc_files": len(buildings),
        "independent_projects": 0,
        "parsed": parsed,
        "skipped": skipped,
        "with_wall_to_floor": len(usable),
        "files": tables,
        "note": "Student IFC models are buildings, not DYAR finishing projects.",
    }
    write_json(summary, dest / "summary.json")
    return summary
