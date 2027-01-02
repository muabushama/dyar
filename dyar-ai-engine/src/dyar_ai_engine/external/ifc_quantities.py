"""Read measured spaces and walls from IFC STEP files without a CAD dependency.

Supports only what the quantity checks need: extruded space footprints, wall sizes, the
openings that cut each wall, and the areas or volumes the authoring tool published.
Any other geometry is reported as unresolved instead of being approximated.
"""

from __future__ import annotations

import re
from collections import defaultdict
from decimal import Decimal
from pathlib import Path
from typing import Any

from dyar_ai_engine.external.records import decimal_text

_STATEMENT = re.compile(r"#(\d+)\s*=\s*(\w+)\s*\((.*?)\)\s*;\s*(?=#\d+\s*=|ENDSEC)", re.S)
_TOKEN = re.compile(r"'(?:[^']|'')*'|[(),]|[^(),'\s][^(),']*")
_UNICODE = re.compile(r"\\X2\\([0-9A-F]+)\\X0\\")
_WALLS = ("IFCWALL", "IFCWALLSTANDARDCASE")


class Ref(int):
    """Reference to another STEP entity."""


def _text(raw: str) -> str:
    return _UNICODE.sub(
        lambda hit: bytes.fromhex(hit[1]).decode("utf-16-be"), raw[1:-1].replace("''", "'")
    )


def _parse(body: str) -> list[Any]:
    root: list[Any] = []
    stack = [root]
    for token in _TOKEN.findall(body):
        token = token.strip()
        if token == "(":
            child: list[Any] = []
            if stack[-1] and isinstance(stack[-1][-1], str) and stack[-1][-1].startswith("IFC"):
                stack[-1].pop()
            stack[-1].append(child)
            stack.append(child)
        elif token == ")":
            stack.pop()
        elif token and token != ",":
            stack[-1].append(_atom(token))
    return root


def _atom(token: str) -> Any:
    if token.startswith("'"):
        return _text(token)
    if token.startswith("#"):
        return Ref(token[1:])
    if token in {"$", "*"}:
        return None
    if re.fullmatch(r"[-+]?\d+(?:\.\d*)?(?:E[-+]?\d+)?", token):
        return Decimal(token)
    return token


class StepModel:
    def __init__(self, text: str) -> None:
        self._raw = {int(n): (kind.upper(), body) for n, kind, body in _STATEMENT.findall(text)}
        self._args: dict[int, list[Any]] = {}
        self.by_type: dict[str, list[int]] = defaultdict(list)
        for number, (kind, _) in self._raw.items():
            self.by_type[kind].append(number)
        self.to_metre = self._length_scale()

    @classmethod
    def read(cls, path: Path) -> StepModel:
        return cls(Path(path).read_text(encoding="latin-1"))

    def kind(self, ref: int) -> str:
        return self._raw[ref][0] if ref in self._raw else ""

    def args(self, ref: int) -> list[Any]:
        if ref not in self._args:
            self._args[ref] = _parse(self._raw[ref][1])
        return self._args[ref]

    def _length_scale(self) -> Decimal:
        for assignment in self.by_type["IFCUNITASSIGNMENT"]:
            for unit in self.args(assignment)[0]:
                args = self.args(unit)
                if ".LENGTHUNIT." not in args:
                    continue
                if self.kind(unit) != "IFCSIUNIT":
                    raise ValueError("non-SI length unit is not supported")
                return {None: Decimal(1), ".MILLI.": Decimal("0.001"),
                        ".CENTI.": Decimal("0.01")}[args[2]]  # fmt: skip
        raise ValueError("length unit missing")


def _bodies(model: StepModel, product_shape: int | None) -> list[int]:
    """Solids of the Body representation, following mapped items."""
    if not product_shape:
        return []
    found: list[int] = []
    for representation in model.args(product_shape)[2]:
        _, identifier, _, items = model.args(representation)
        if identifier not in (None, "Body"):
            continue
        for item in items:
            if model.kind(item) == "IFCMAPPEDITEM":
                source = model.args(item)[0]
                found.extend(model.args(model.args(source)[1])[3])
            else:
                found.append(item)
    return found


def _outline(model: StepModel, profile: int) -> list[tuple[Decimal, Decimal]] | None:
    kind, args = model.kind(profile), model.args(profile)
    scale = model.to_metre
    if kind == "IFCRECTANGLEPROFILEDEF":
        dx, dy = args[3] * scale / 2, args[4] * scale / 2
        return [(-dx, -dy), (dx, -dy), (dx, dy), (-dx, dy)]
    if kind != "IFCARBITRARYCLOSEDPROFILEDEF":
        return None
    curve = args[2]
    if model.kind(curve) == "IFCPOLYLINE":
        points = [model.args(point)[0] for point in model.args(curve)[0]]
    elif model.kind(curve) == "IFCINDEXEDPOLYCURVE" and model.args(curve)[1] is None:
        points = model.args(model.args(curve)[0])[0]
    else:
        return None
    outline = [(x * scale, y * scale) for x, y in points]
    return outline[:-1] if len(outline) > 1 and outline[0] == outline[-1] else outline


def _extrusion(model: StepModel, solids: list[int]) -> tuple[list[Any], Decimal] | None:
    if len(solids) != 1 or model.kind(solids[0]) != "IFCEXTRUDEDAREASOLID":
        return None
    profile, _, _, depth = model.args(solids[0])
    outline = _outline(model, profile)
    return None if outline is None else (outline, depth * model.to_metre)


def _box(outline: list[tuple[Decimal, Decimal]]) -> tuple[Decimal, Decimal]:
    xs, ys = [p[0] for p in outline], [p[1] for p in outline]
    return max(xs) - min(xs), max(ys) - min(ys)


def _properties(model: StepModel) -> dict[int, dict[str, Any]]:
    """Numeric occurrence properties and quantities per element; first value wins."""
    out: dict[int, dict[str, Any]] = defaultdict(dict)
    for relation in model.by_type["IFCRELDEFINESBYPROPERTIES"]:
        args = model.args(relation)
        targets, definition = args[4], args[5]
        kind = model.kind(definition)
        if kind not in {"IFCPROPERTYSET", "IFCELEMENTQUANTITY"}:
            continue
        for item in model.args(definition)[-1]:
            values = model.args(item)
            value = values[2] if kind == "IFCPROPERTYSET" and len(values) > 2 else None
            if kind == "IFCELEMENTQUANTITY":
                value = next((v for v in values[3:] if isinstance(v, Decimal)), None)
            if isinstance(value, list):
                value = value[0] if value else None
            if isinstance(value, Decimal):
                for target in targets:
                    out[target].setdefault(str(values[0]), value)
    return out


def read_spaces(path: Path, *, building_id: str) -> list[dict[str, Any]]:
    model = StepModel.read(path)
    props = _properties(model)
    rows = []
    for space in model.by_type["IFCSPACE"]:
        args = model.args(space)
        solid = _extrusion(model, _bodies(model, args[6]))
        measured = next(
            (
                props[space][key]
                for key in (
                    "GSA BIM Area",
                    "090_Pindala",
                    "NetFloorArea",
                    "GrossFloorArea",
                    "FinishFloorArea",
                    "NetArea",
                    "GrossArea",
                    "Area",
                )
                if key in props[space]
            ),
            None,
        )
        rows.append(
            {
                "building_id": building_id,
                "element_id": args[0],
                "room_code": args[2],
                "room_name": args[7],
                "polygon_m": [[decimal_text(x), decimal_text(y)] for x, y in solid[0]]
                if solid
                else None,
                "height_m": decimal_text(solid[1]) if solid else None,
                "published_area_m2": decimal_text(measured),
                "geometry_status": "actual" if solid else "unresolved",
            }
        )
    return rows


def read_walls(path: Path, *, building_id: str) -> list[dict[str, Any]]:
    """Walls that have a published one-side area or volume, with their real openings."""
    model = StepModel.read(path)
    props = _properties(model)
    voids: dict[int, list[int]] = defaultdict(list)
    for relation in model.by_type["IFCRELVOIDSELEMENT"]:
        voids[model.args(relation)[4]].append(model.args(relation)[5])
    fills = {
        model.args(relation)[4]: model.args(relation)[5]
        for relation in model.by_type["IFCRELFILLSELEMENT"]
    }
    rows = []
    for wall in [n for kind in _WALLS for n in model.by_type[kind]]:
        own = props[wall]
        scale = model.to_metre
        args = model.args(wall)
        solid = _extrusion(model, _bodies(model, args[6]))
        depth = solid[1] if solid else None
        openings = [_opening(model, opening, fills.get(opening)) for opening in voids[wall]]
        length, width = own.get("Length"), own.get("Width")
        height = own["Height"] * scale if "Height" in own else depth
        rows.append(
            {
                "building_id": building_id,
                "element_id": args[0],
                "name": args[2],
                "length_m": decimal_text(length * scale) if length is not None else None,
                "height_m": decimal_text(height),
                "height_source": "published" if "Height" in own else "body_extrusion",
                "thickness_m": decimal_text(width * scale) if width is not None else None,
                "published_net_area_m2": decimal_text(own.get("NetSideArea", own.get("Area"))),
                "published_net_volume_m3": decimal_text(own.get("NetVolume", own.get("Volume"))),
                "openings": openings,
                "simple_prism": solid is not None,
                "openings_resolved": all(item["width_m"] is not None for item in openings),
            }
        )
    return rows


def _opening(model: StepModel, opening: int, filler: int | None) -> dict[str, Any]:
    solid = _extrusion(model, _bodies(model, model.args(opening)[6]))
    kind = model.kind(filler) if filler is not None else ""
    nominal_h = nominal_w = None
    if kind in {"IFCDOOR", "IFCWINDOW"}:
        nominal_h, nominal_w = model.args(filler)[8:10]
    return {
        "kind": {"IFCDOOR": "door", "IFCWINDOW": "window"}.get(kind, "other"),
        "width_m": decimal_text(nominal_w * model.to_metre) if nominal_w is not None else None,
        "height_m": decimal_text(nominal_h * model.to_metre) if nominal_h is not None else None,
        "hole_box_m": [decimal_text(v) for v in _box(solid[0])] if solid else None,
    }
