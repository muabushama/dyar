"""Engineer-confirmed measurements. Never treated as model predictions."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from dyar_ai_engine.estimator.calc import recalculate, round_quantity
from dyar_ai_engine.estimator.storage import now_utc, write_private
from dyar_ai_engine.estimator.types import Estimate, EstimateLine, EstimatorError
from dyar_ai_engine.mvp.drawing_qty import (
    CEILING_FAMILIES,
    COUNT_UNITS,
    FLOOR_FAMILIES,
    LENGTH_UNITS,
    WALL_FAMILIES,
    DrawingFeatures,
)

MEASUREMENTS_FILE = "measurements.json"
ENGINEER_METHOD = "verified_measurement"
_AREA = Decimal("0.001")
ROOM_TYPES = (
    "living",
    "reception",
    "dining",
    "bedroom",
    "bathroom",
    "kitchen",
    "corridor",
    "terrace",
    "other",
)


class OpeningMeasurement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: str
    count: int = Field(ge=0)
    width_m: Decimal | None = None
    height_m: Decimal | None = None


class RoomMeasurement(BaseModel):
    """One room as confirmed or entered by the engineer."""

    model_config = ConfigDict(extra="forbid")

    room_id: str
    label: str
    room_type: str
    length_m: Decimal | None = None
    width_m: Decimal | None = None
    floor_area_m2: Decimal | None = None
    ceiling_height_m: Decimal | None = None
    wall_lengths_m: list[Decimal] = Field(default_factory=list)
    openings: list[OpeningMeasurement] = Field(default_factory=list)
    finishes: list[str] = Field(default_factory=list)
    confirmed: bool = True
    notes: str = ""


class ProjectMeasurements(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = "1.1.0"
    source: str = "engineer"
    at: str = ""
    reviewer: str = ""
    reason: str = ""
    rooms: list[RoomMeasurement] = Field(default_factory=list)
    contractual_scope: list[str] = Field(default_factory=list)
    finishes: list[str] = Field(default_factory=list)


def measurements_path(directory: Path) -> Path:
    return directory / MEASUREMENTS_FILE


def load_measurements(directory: Path) -> ProjectMeasurements | None:
    path = measurements_path(directory)
    if not path.is_file():
        return None
    return ProjectMeasurements.model_validate_json(path.read_text(encoding="utf-8"))


def save_measurements(directory: Path, payload: ProjectMeasurements) -> ProjectMeasurements:
    _validate(payload)
    stored = payload.model_copy(update={"at": payload.at or now_utc(), "source": "engineer"})
    write_private(
        measurements_path(directory),
        (stored.model_dump_json(indent=2) + "\n").encode("utf-8"),
    )
    return stored


def overlay_measurements(estimate: Estimate, directory: Path) -> Estimate:
    """Replace supported predicted quantities with engineer-verified ones.

    Original predicted values stay in raw_quantity. Manual corrections applied later
    still win because history is replayed after this overlay.
    """
    payload = load_measurements(directory)
    if payload is None or not payload.rooms:
        return estimate
    features = features_from_measurements(payload)
    scope = {item.strip() for item in payload.contractual_scope if item.strip()}
    lines = [
        _apply_line(line, features, payload, scope) for line in estimate.lines
    ]
    lines, totals = recalculate(lines)
    warnings = [
        item
        for item in estimate.warnings
        if not item.startswith("قياسات المهندس")
    ]
    warnings.append(
        "قياسات المهندس استُخدمت للكميات المدعومة فقط، وليست تنبؤاً من النموذج."
    )
    return estimate.model_copy(update={"lines": lines, "totals": totals, "warnings": warnings})


def features_from_measurements(payload: ProjectMeasurements) -> DrawingFeatures:
    floor = Decimal("0")
    ceiling = Decimal("0")
    wall = Decimal("0")
    perimeter = Decimal("0")
    doors = 0
    windows = 0
    have_floor = have_ceiling = have_wall = have_perimeter = False
    rooms: list[str] = []
    notes: list[str] = ["engineer_measurement"]
    for room in payload.rooms:
        if not room.confirmed:
            continue
        rooms.append(room.label or room.room_id)
        area = _floor_area(room)
        if area is not None:
            floor += area
            have_floor = True
            ceiling += area
            have_ceiling = True
        peri = _perimeter(room)
        if peri is not None:
            perimeter += peri
            have_perimeter = True
        wall_area = _wall_area(room, peri)
        if wall_area is not None:
            wall += wall_area
            have_wall = True
        for opening in room.openings:
            if opening.kind == "door":
                doors += opening.count
            elif opening.kind == "window":
                windows += opening.count
        notes.extend(f"finish:{token}" for token in room.finishes)
    notes.extend(f"scope:{token}" for token in payload.contractual_scope)
    notes.extend(f"project_finish:{token}" for token in payload.finishes)
    return DrawingFeatures(
        rooms=rooms,
        floor_area_m2=floor if have_floor else None,
        ceiling_area_m2=ceiling if have_ceiling else None,
        wall_area_m2=wall if have_wall else None,
        perimeter_m=perimeter if have_perimeter else None,
        door_count=doors or None,
        window_count=windows or None,
        notes=notes,
        coverage={
            "floor_area": have_floor,
            "ceiling_area": have_ceiling,
            "wall_area": have_wall,
            "perimeter": have_perimeter,
            "doors": doors > 0,
            "windows": windows > 0,
        },
    )


def coverage_report(payload: ProjectMeasurements) -> dict[str, object]:
    features = features_from_measurements(payload)
    return {
        "rooms": len([room for room in payload.rooms if room.confirmed]),
        "floor_area_m2": _fmt(features.floor_area_m2),
        "ceiling_area_m2": _fmt(features.ceiling_area_m2),
        "wall_area_m2": _fmt(features.wall_area_m2),
        "perimeter_m": _fmt(features.perimeter_m),
        "door_count": features.door_count,
        "window_count": features.window_count,
        "contractual_scope": list(payload.contractual_scope),
        "coverage": features.coverage,
        "source": "engineer",
        "not_a_prediction": True,
    }


def _apply_line(
    line: EstimateLine,
    features: DrawingFeatures,
    payload: ProjectMeasurements,
    scope: set[str],
) -> EstimateLine:
    family = line.category
    if scope and family not in scope:
        evidence = _unique(
            line.evidence,
            "engineer_scope:excluded",
            f"خارج النطاق التعاقدي المؤكد ({family})",
        )
        return line.model_copy(update={"inclusion": "excluded", "evidence": evidence})
    derived = _quantity_for_line(line, features)
    if derived is None:
        return line
    quantity, rule = derived
    evidence = _unique(
        line.evidence,
        "engineer_measurement",
        f"engineer_rule:{rule}",
        *features.notes,
    )
    return line.model_copy(
        update={
            "quantity": round_quantity(quantity),
            "quantity_method": ENGINEER_METHOD,
            "evidence": evidence,
        }
    )


def _quantity_for_line(
    line: EstimateLine, features: DrawingFeatures
) -> tuple[Decimal, str] | None:
    unit = line.unit
    family = line.category
    if unit == "m2" and family in FLOOR_FAMILIES and features.floor_area_m2 is not None:
        return features.floor_area_m2, "engineer_floor_area"
    if unit == "m2" and family in CEILING_FAMILIES and features.ceiling_area_m2 is not None:
        return features.ceiling_area_m2, "engineer_ceiling_area"
    if unit == "m2" and family in WALL_FAMILIES and features.wall_area_m2 is not None:
        return features.wall_area_m2, "engineer_wall_area"
    if unit in LENGTH_UNITS and family == "skirting" and features.perimeter_m is not None:
        return features.perimeter_m, "engineer_perimeter"
    if unit in COUNT_UNITS and family == "door" and features.door_count:
        return Decimal(features.door_count), "engineer_door_count"
    if unit in COUNT_UNITS and family == "window" and features.window_count:
        return Decimal(features.window_count), "engineer_window_count"
    return None


def _floor_area(room: RoomMeasurement) -> Decimal | None:
    if room.floor_area_m2 is not None:
        return room.floor_area_m2
    if room.length_m is not None and room.width_m is not None:
        return room.length_m * room.width_m
    return None


def _perimeter(room: RoomMeasurement) -> Decimal | None:
    if room.wall_lengths_m:
        return sum(room.wall_lengths_m, Decimal("0"))
    if room.length_m is not None and room.width_m is not None:
        return (room.length_m + room.width_m) * 2
    return None


def _wall_area(room: RoomMeasurement, perimeter: Decimal | None) -> Decimal | None:
    if room.ceiling_height_m is None:
        return None
    if room.wall_lengths_m:
        return sum(
            (length * room.ceiling_height_m for length in room.wall_lengths_m),
            Decimal("0"),
        )
    if perimeter is not None:
        return perimeter * room.ceiling_height_m
    return None


def _validate(payload: ProjectMeasurements) -> None:
    if not payload.rooms:
        raise EstimatorError("أدخل غرفة واحدة على الأقل.")
    seen: set[str] = set()
    for room in payload.rooms:
        if room.room_id in seen:
            raise EstimatorError("رمز الغرفة مكرر.")
        seen.add(room.room_id)
        if room.room_type not in ROOM_TYPES:
            raise EstimatorError("نوع الغرفة غير معروف.")
        for value in (room.length_m, room.width_m, room.floor_area_m2, room.ceiling_height_m):
            if value is not None and value <= 0:
                raise EstimatorError("أبعاد الغرفة يجب أن تكون أكبر من صفر.")
        for length in room.wall_lengths_m:
            if length <= 0:
                raise EstimatorError("طول الحائط يجب أن يكون أكبر من صفر.")
        for opening in room.openings:
            if opening.kind not in {"door", "window"}:
                raise EstimatorError("نوع الفتحة يجب أن يكون باباً أو شباكاً.")
            for value in (opening.width_m, opening.height_m):
                if value is not None and value <= 0:
                    raise EstimatorError("أبعاد الفتحة يجب أن تكون أكبر من صفر.")


def _unique(existing: list[str], *items: str) -> list[str]:
    return list(dict.fromkeys([*existing, *[item for item in items if item]]))


def _fmt(value: Decimal | None) -> str | None:
    if value is None:
        return None
    return format(value.quantize(_AREA), "f")


def parse_room_form(rows: list[dict[str, object]]) -> list[RoomMeasurement]:
    """Build rooms from a Streamlit/CLI table. Empty numeric cells stay unknown."""
    rooms: list[RoomMeasurement] = []
    for index, row in enumerate(rows, start=1):
        label = str(row.get("label") or row.get("الغرفة") or "").strip()
        if not label and not any(row.values()):
            continue
        room_type = str(row.get("room_type") or row.get("النوع") or "other").strip() or "other"
        rooms.append(
            RoomMeasurement(
                room_id=str(row.get("room_id") or f"R{index:03d}"),
                label=label or f"غرفة {index}",
                room_type=room_type if room_type in ROOM_TYPES else "other",
                length_m=_optional_decimal(row.get("length_m") or row.get("الطول")),
                width_m=_optional_decimal(row.get("width_m") or row.get("العرض")),
                floor_area_m2=_optional_decimal(row.get("floor_area_m2") or row.get("المساحة")),
                ceiling_height_m=_optional_decimal(
                    row.get("ceiling_height_m") or row.get("ارتفاع_السقف")
                ),
                wall_lengths_m=_decimal_list(row.get("wall_lengths_m") or row.get("أطوال_الحوائط")),
                openings=_openings(row),
                finishes=_tokens(row.get("finishes") or row.get("التشطيبات")),
                confirmed=bool(row.get("confirmed", True)),
                notes=str(row.get("notes") or row.get("ملاحظات") or ""),
            )
        )
    return rooms


def _openings(row: dict[str, object]) -> list[OpeningMeasurement]:
    found: list[OpeningMeasurement] = []
    doors = _optional_int(row.get("door_count") or row.get("عدد_الأبواب"))
    windows = _optional_int(row.get("window_count") or row.get("عدد_النوافذ"))
    if doors:
        found.append(
            OpeningMeasurement(
                kind="door",
                count=doors,
                width_m=_optional_decimal(row.get("door_width_m") or row.get("عرض_الباب")),
                height_m=_optional_decimal(row.get("door_height_m") or row.get("ارتفاع_الباب")),
            )
        )
    if windows:
        found.append(
            OpeningMeasurement(
                kind="window",
                count=windows,
                width_m=_optional_decimal(row.get("window_width_m") or row.get("عرض_الشباك")),
                height_m=_optional_decimal(row.get("window_height_m") or row.get("ارتفاع_الشباك")),
            )
        )
    return found


def _optional_decimal(value: object) -> Decimal | None:
    if value in (None, "", "-"):
        return None
    text = str(value).strip().replace("٫", ".")
    if not text:
        return None
    amount = Decimal(text)
    if amount <= 0:
        raise EstimatorError("القيمة المقاسة يجب أن تكون أكبر من صفر.")
    return amount


def _optional_int(value: object) -> int | None:
    if value in (None, "", "-"):
        return None
    count = int(str(value).strip())
    if count < 0:
        raise EstimatorError("العدد لا يمكن أن يكون سالباً.")
    return count or None


def _decimal_list(value: object) -> list[Decimal]:
    if value in (None, "", []):
        return []
    if isinstance(value, list):
        return [item for item in (_optional_decimal(part) for part in value) if item is not None]
    return [
        item
        for item in (_optional_decimal(part) for part in str(value).replace("،", ",").split(","))
        if item is not None
    ]


def _tokens(value: object) -> list[str]:
    if value in (None, "", []):
        return []
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    return [part.strip() for part in str(value).replace("،", ",").split(",") if part.strip()]
