"""External quantity factors. Never convert foreign rates. Missing stays missing."""

from __future__ import annotations

import json
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from dyar_ai_engine.mvp.drawing_qty import DrawingFeatures
from dyar_ai_engine.mvp.retrieve import HistoricalItem

FACTORS_FILE = Path("external") / "qty_factors.json"
WALL_FAMILIES = {"paint", "paint_plastic", "paint_oil", "plaster"}
FLOOR_FAMILIES = {"ceramic_tile", "porcelain_tile", "marble", "parquet"}
CEILING_FAMILIES = {"gypsum_ceiling", "gypsum_board"}


def load_qty_factors(artifact_root: Path) -> dict[str, Any]:
    path = Path(artifact_root) / FACTORS_FILE
    if not path.is_file():
        return {}
    payload = json.loads(path.read_text(encoding="utf-8"))
    return payload if isinstance(payload, dict) else {}


def quantity_from_external(
    item: HistoricalItem, features: DrawingFeatures, factors: dict[str, Any]
) -> tuple[Decimal, str] | None:
    """Apply a disclosed external factor only when the drawing measurement exists."""
    if not factors or item.unit != "m2":
        return None
    family = item.family
    if family in FLOOR_FAMILIES and features.floor_area_m2 is not None:
        factor = _decimal(factors.get("floor_to_floor"))
        if factor is None:
            return None
        qty = (features.floor_area_m2 * factor).quantize(Decimal("0.01"))
        return qty, f"external_floor_factor source={factors.get('floor_source')}"
    if family in CEILING_FAMILIES and features.ceiling_area_m2 is not None:
        factor = _decimal(factors.get("ceiling_to_ceiling"))
        if factor is None:
            return None
        qty = (features.ceiling_area_m2 * factor).quantize(Decimal("0.01"))
        return qty, f"external_ceiling_factor source={factors.get('ceiling_source')}"
    if family in WALL_FAMILIES:
        if features.wall_area_m2 is not None:
            return None
        factor = _decimal(factors.get("wall_to_floor"))
        if factor is None or features.floor_area_m2 is None:
            return None
        qty = (features.floor_area_m2 * factor).quantize(Decimal("0.01"))
        return qty, f"external_wall_to_floor source={factors.get('wall_source')}"
    return None


def _decimal(value: object) -> Decimal | None:
    if value in (None, ""):
        return None
    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    if parsed <= 0:
        return None
    return parsed
