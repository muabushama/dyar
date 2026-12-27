"""Deterministic takeoff rules. Waste and hidden sizes are never invented."""

from __future__ import annotations

from decimal import Decimal

from dyar_ai_engine.quantity.geometry import (
    net_wall_area,
    openings_on_wall,
    polygon_area,
    wall_volume,
)
from dyar_ai_engine.quantity.traces import TraceSink, quantize_qty
from dyar_ai_engine.quantity.types import (
    QtyUnit,
    QuantityBasis,
    QuantityLine,
    RoomInput,
    SurfaceInput,
    TakeoffModel,
    TakeoffPolicy,
    WallInput,
    WorkFamily,
)


def compute_lines(model: TakeoffModel) -> list[QuantityLine]:
    lines: list[QuantityLine] = []
    for room in model.rooms:
        lines.extend(_room_lines(room, model.policy))
    return lines


def _room_lines(room: RoomInput, policy: TakeoffPolicy) -> list[QuantityLine]:
    excluded = {item.casefold() for item in room.scope_exclusions}
    lines: list[QuantityLine] = []
    floor = polygon_area(room.polygon_m)
    scope = "roof_outdoor" if room.kind == "roof_outdoor" else "interior"

    if room.demolition and "demolition" not in excluded:
        lines.append(
            _area_line(
                room,
                family="demolition",
                unit="m2",
                installed=floor,
                expression="floor_polygon_area",
                basis="deterministically_calculated",
                scope=scope,
                policy=policy,
                refs=[f"room:{room.room_id}:polygon"],
                depends=[f"room:{room.room_id}"],
            )
        )
    if "floor_finish" not in excluded and _has_surface(room, "floor_finish"):
        coverage = _coverage(room, "floor_finish")
        installed = None if floor is None or coverage is None else floor * coverage
        lines.append(
            _area_line(
                room,
                family="floor_finish",
                unit="m2",
                installed=installed,
                expression="polygon_area × coverage",
                basis="deterministically_calculated",
                scope=scope,
                policy=policy,
                refs=[f"room:{room.room_id}:polygon"],
                depends=[f"room:{room.room_id}"],
                extra_operands={"coverage": coverage, "area": floor},
            )
        )
    if "masonry" not in excluded and room.walls:
        lines.append(_masonry(room, policy, scope))
    if "plastering" not in excluded and _has_surface(room, "plastering"):
        lines.append(_wall_finish(room, policy, scope, "plastering"))
    if "painting" not in excluded and _has_surface(room, "painting"):
        lines.append(_wall_finish(room, policy, scope, "painting"))
    if "wall_cladding" not in excluded:
        for surface in _surfaces(room, "wall_cladding"):
            lines.append(_cladding(room, surface, policy, scope))
    if "waterproofing" not in excluded and _has_surface(room, "waterproofing"):
        lines.append(_waterproofing(room, policy, scope))
    if "gypsum_board" not in excluded and _has_surface(room, "gypsum_board"):
        lines.append(_gypsum(room, policy, scope, floor))
    if "skirting" not in excluded and _has_surface(room, "skirting"):
        lines.append(_skirting(room, policy, scope))
    if "decorative_molding" not in excluded:
        for surface in _surfaces(room, "decorative_molding"):
            lines.append(_molding(room, surface, policy, scope))
    lines.extend(_openings_and_aluminum(room, policy, scope, excluded))
    lines.extend(_counts(room, policy, scope, excluded))
    if "carpentry" not in excluded:
        for surface in _surfaces(room, "carpentry"):
            lines.append(_carpentry(room, surface, policy, scope))
    if any(surface.family == "hidden_service" for surface in room.surfaces):
        lines.append(_hidden(room, scope))
    return lines


def _masonry(room: RoomInput, policy: TakeoffPolicy, scope: str) -> QuantityLine:
    trace = TraceSink("sum(length × height × thickness) for count_structure walls")
    total = Decimal("0")
    complete = True
    depends: list[str] = []
    for wall in room.walls:
        depends.append(f"wall:{wall.wall_id}")
        if not wall.count_structure:
            trace.note(f"{wall.wall_id} shared; structure not counted here")
            continue
        volume = wall_volume(wall)
        trace.operand(f"{wall.wall_id}.L", wall.length_m)
        trace.operand(f"{wall.wall_id}.H", wall.height_m)
        trace.operand(f"{wall.wall_id}.T", wall.thickness_m)
        if volume is None:
            complete = False
            trace.note(f"{wall.wall_id} missing L/H/T; masonry not invented")
            continue
        total += volume
        trace.step("wall_volume", volume, L=wall.length_m, H=wall.height_m, T=wall.thickness_m)
    installed = quantize_qty(total) if complete and room.walls else None
    if not room.walls:
        complete = False
    return _finish_line(
        room,
        family="masonry",
        unit="m3",
        installed=installed,
        basis="deterministically_calculated" if complete else "unknown_needs_review",
        scope=scope,
        policy=policy,
        trace=trace,
        refs=[f"room:{room.room_id}:walls"],
        depends=depends,
        complete=complete,
    )


def _wall_finish(
    room: RoomInput, policy: TakeoffPolicy, scope: str, family: WorkFamily
) -> QuantityLine:
    trace = TraceSink("sum(wall L×H − opening W×H)")
    total = Decimal("0")
    complete = True
    depends: list[str] = []
    coverage = _coverage(room, family)
    for wall in room.walls:
        depends.append(f"wall:{wall.wall_id}")
        net = net_wall_area(room, wall, deduct=policy.deduct_openings)
        if net is None:
            complete = False
            trace.note(f"{wall.wall_id} net unknown (missing height or opening size)")
            continue
        total += net
        trace.step("net_wall", net, length=wall.length_m, height=wall.height_m)
    installed = None
    if complete and coverage is not None:
        installed = quantize_qty(total * coverage)
    elif complete:
        installed = quantize_qty(total)
    return _finish_line(
        room,
        family=family,
        unit="m2",
        installed=installed,
        basis="deterministically_calculated" if complete else "unknown_needs_review",
        scope=scope,
        policy=policy,
        trace=trace,
        refs=[f"room:{room.room_id}:walls"],
        depends=depends,
        complete=complete,
        extra={"coverage": coverage},
    )


def _cladding(
    room: RoomInput, surface: SurfaceInput, policy: TakeoffPolicy, scope: str
) -> QuantityLine:
    wall = _wall(room, surface.wall_id)
    trace = TraceSink("wall_net_area × coverage")
    depends = [f"wall:{surface.wall_id}"] if surface.wall_id else []
    if wall is None:
        trace.note("cladding wall_id missing")
        return _finish_line(
            room,
            family="wall_cladding",
            unit="m2",
            installed=None,
            basis="unknown_needs_review",
            scope=scope,
            policy=policy,
            trace=trace,
            refs=[],
            depends=depends,
            complete=False,
        )
    net = net_wall_area(room, wall, deduct=policy.deduct_openings)
    coverage = surface.coverage if surface.coverage is not None else Decimal("1")
    installed = None if net is None else quantize_qty(net * coverage)
    trace.step("cladding", installed, net=net, coverage=coverage)
    return _finish_line(
        room,
        family="wall_cladding",
        unit="m2",
        installed=installed,
        basis="deterministically_calculated" if installed is not None else "unknown_needs_review",
        scope=scope,
        policy=policy,
        trace=trace,
        refs=[f"wall:{wall.wall_id}"],
        depends=depends,
        complete=installed is not None,
    )


def _waterproofing(room: RoomInput, policy: TakeoffPolicy, scope: str) -> QuantityLine:
    surface = _surfaces(room, "waterproofing")[0]
    trace = TraceSink("floor_area + sum(length × wet_height) − wet opening")
    floor = polygon_area(room.polygon_m)
    wet = surface.wet_height_m
    trace.operand("floor", floor)
    trace.operand("wet_height", wet)
    if wet is None or floor is None:
        trace.note("waterproofing wet_height/floor missing; 1.80 m not assumed")
        return _finish_line(
            room,
            family="waterproofing",
            unit="m2",
            installed=None,
            basis="unknown_needs_review",
            scope=scope,
            policy=policy,
            trace=trace,
            refs=[f"room:{room.room_id}"],
            depends=[f"room:{room.room_id}"],
            complete=False,
        )
    walls_total = Decimal("0")
    complete = True
    for wall in room.walls:
        if wall.length_m is None:
            complete = False
            continue
        face = wall.length_m * wet
        deduct = Decimal("0")
        for opening in openings_on_wall(room, wall.wall_id):
            if opening.width_m is None or opening.height_m is None:
                complete = False
                continue
            deduct += opening.width_m * min(opening.height_m, wet)
        walls_total += face - deduct
        trace.step("wet_face", face - deduct, length=wall.length_m, wet=wet, deduct=deduct)
    installed = quantize_qty(floor + walls_total) if complete else None
    return _finish_line(
        room,
        family="waterproofing",
        unit="m2",
        installed=installed,
        basis="deterministically_calculated" if complete else "unknown_needs_review",
        scope=scope,
        policy=policy,
        trace=trace,
        refs=[f"room:{room.room_id}:waterproofing"],
        depends=[f"room:{room.room_id}"],
        complete=complete,
    )


def _gypsum(
    room: RoomInput, policy: TakeoffPolicy, scope: str, floor: Decimal | None
) -> QuantityLine:
    surface = _surfaces(room, "gypsum_board")[0]
    if surface.target == "ceiling":
        installed = floor
        expression = "ceiling_polygon_area"
        depends = [f"room:{room.room_id}"]
    else:
        return _wall_finish(room, policy, scope, "gypsum_board")
    return _area_line(
        room,
        family="gypsum_board",
        unit="m2",
        installed=installed,
        expression=expression,
        basis="deterministically_calculated",
        scope=scope,
        policy=policy,
        refs=[f"room:{room.room_id}:ceiling"],
        depends=depends,
    )


def _skirting(room: RoomInput, policy: TakeoffPolicy, scope: str) -> QuantityLine:
    _ = policy
    trace = TraceSink("sum(wall.length) − sum(door.width)")
    total = Decimal("0")
    complete = True
    depends: list[str] = []
    for wall in room.walls:
        depends.append(f"wall:{wall.wall_id}")
        if wall.length_m is None:
            complete = False
            continue
        total += wall.length_m
    doors = Decimal("0")
    for opening in room.openings:
        if opening.kind != "door":
            continue
        if opening.width_m is None:
            complete = False
            continue
        doors += opening.width_m
    installed = quantize_qty(total - doors) if complete else None
    trace.step("skirting", installed, walls=total, doors=doors)
    return _finish_line(
        room,
        family="skirting",
        unit="lm",
        installed=installed,
        basis="deterministically_calculated" if complete else "unknown_needs_review",
        scope=scope,
        policy=policy,
        trace=trace,
        refs=[f"room:{room.room_id}:skirting"],
        depends=depends,
        complete=complete,
    )


def _molding(
    room: RoomInput, surface: SurfaceInput, policy: TakeoffPolicy, scope: str
) -> QuantityLine:
    length = surface.length_m
    basis: QuantityBasis = "directly_measured" if length is not None else "unknown_needs_review"
    return _area_line(
        room,
        family="decorative_molding",
        unit="lm",
        installed=length,
        expression="explicit_length",
        basis=basis,
        scope=scope,
        policy=policy,
        refs=[f"room:{room.room_id}:molding"],
        depends=[f"room:{room.room_id}"],
    )


def _openings_and_aluminum(
    room: RoomInput, policy: TakeoffPolicy, scope: str, excluded: set[str]
) -> list[QuantityLine]:
    lines: list[QuantityLine] = []
    doors = [item for item in room.openings if item.kind == "door"]
    windows = [item for item in room.openings if item.kind == "window"]
    if "door" not in excluded and doors:
        lines.append(
            _count_line(
                room,
                family="door",
                unit="count",
                installed=Decimal(len(doors)),
                basis="directly_measured",
                scope=scope,
                policy=policy,
                refs=[f"room:{room.room_id}:doors"],
            )
        )
    if "window" not in excluded and windows:
        lines.append(
            _count_line(
                room,
                family="window",
                unit="count",
                installed=Decimal(len(windows)),
                basis="directly_measured",
                scope=scope,
                policy=policy,
                refs=[f"room:{room.room_id}:windows"],
            )
        )
    if "aluminum" not in excluded and windows:
        frame = Decimal("0")
        complete = True
        for window in windows:
            if window.width_m is None or window.height_m is None:
                complete = False
                continue
            frame += Decimal("2") * (window.width_m + window.height_m)
        installed = quantize_qty(frame) if complete else None
        line = _area_line(
            room,
            family="aluminum",
            unit="lm",
            installed=installed,
            expression="sum(2 × (W + H)) for windows",
            basis="deterministically_calculated" if complete else "unknown_needs_review",
            scope=scope,
            policy=policy,
            refs=[f"room:{room.room_id}:windows"],
            depends=[f"opening:{item.opening_id}" for item in windows],
        )
        kg_rate = policy.kg_per_lm.get("aluminum")
        if installed is not None and kg_rate is not None:
            kg_line = _area_line(
                room,
                family="aluminum",
                unit="kg",
                installed=quantize_qty(installed * kg_rate),
                expression="frame_lm × kg_per_lm",
                basis="deterministically_calculated",
                scope=scope,
                policy=policy,
                refs=[f"room:{room.room_id}:windows"],
                depends=[f"opening:{item.opening_id}" for item in windows],
                extra_operands={"kg_per_lm": kg_rate},
            )
            kg_line.line_id = f"{room.space_key}.aluminum.kg"
            lines.append(kg_line)
        lines.append(line)
    return lines


def _counts(
    room: RoomInput, policy: TakeoffPolicy, scope: str, excluded: set[str]
) -> list[QuantityLine]:
    lines: list[QuantityLine] = []
    mapping: tuple[tuple[str, WorkFamily, int | None], ...] = (
        ("electrical_point", "electrical_point", room.counts.electrical_points),
        ("lighting", "lighting", room.counts.lighting),
        ("plumbing_fixture", "plumbing_fixture", room.counts.plumbing_fixtures),
    )
    for key, family, value in mapping:
        if key in excluded or family in excluded:
            continue
        if value is None:
            continue
        lines.append(
            _count_line(
                room,
                family=family,
                unit="count",
                installed=Decimal(value),
                basis="directly_measured",
                scope=scope,
                policy=policy,
                refs=[f"room:{room.room_id}:{key}"],
            )
        )
    return lines


def _carpentry(
    room: RoomInput, surface: SurfaceInput, policy: TakeoffPolicy, scope: str
) -> QuantityLine:
    if surface.lump:
        return _count_line(
            room,
            family="carpentry",
            unit="lump_sum",
            installed=Decimal("1"),
            basis="directly_measured",
            scope=scope,
            policy=policy,
            refs=[f"room:{room.room_id}:carpentry"],
        )
    factor = policy.historical_factors.get("carpentry")
    if factor is not None:
        floor = polygon_area(room.polygon_m)
        installed = None if floor is None else quantize_qty(floor * factor)
        return _area_line(
            room,
            family="carpentry",
            unit="m2",
            installed=installed,
            expression="floor_area × historical_factor",
            basis="historically_estimated",
            scope=scope,
            policy=policy,
            refs=[f"room:{room.room_id}:carpentry"],
            depends=[f"room:{room.room_id}"],
        )
    return _area_line(
        room,
        family="carpentry",
        unit="m2",
        installed=None,
        expression="unknown without lump or historical factor",
        basis="unknown_needs_review",
        scope=scope,
        policy=policy,
        refs=[f"room:{room.room_id}:carpentry"],
        depends=[f"room:{room.room_id}"],
    )


def _hidden(room: RoomInput, scope: str) -> QuantityLine:
    return QuantityLine(
        line_id=f"{room.space_key}.hidden_service",
        family="hidden_service",
        room_key=room.space_key,
        unit="lm",
        installed=None,
        purchasing=None,
        basis="unknown_needs_review",
        scope="interior" if scope == "interior" else "roof_outdoor",
        source_refs=[f"room:{room.room_id}:hidden"],
        expression="hidden conduit/insulation length not on drawing",
        trace_status="incomplete",
        notes="not invented from typical embedment depths",
    )


def _area_line(
    room: RoomInput,
    *,
    family: WorkFamily,
    unit: QtyUnit,
    installed: Decimal | None,
    expression: str,
    basis: QuantityBasis,
    scope: str,
    policy: TakeoffPolicy,
    refs: list[str],
    depends: list[str],
    extra_operands: dict[str, Decimal | None] | None = None,
) -> QuantityLine:
    trace = TraceSink(expression)
    if extra_operands:
        for key, value in extra_operands.items():
            trace.operand(key, value)
    if installed is not None:
        installed = quantize_qty(installed)
        trace.step("quantize", installed, raw=installed)
    return _finish_line(
        room,
        family=family,
        unit=unit,
        installed=installed,
        basis=basis if installed is not None else "unknown_needs_review",
        scope=scope,
        policy=policy,
        trace=trace,
        refs=refs,
        depends=depends,
        complete=installed is not None,
    )


def _count_line(
    room: RoomInput,
    *,
    family: WorkFamily,
    unit: QtyUnit,
    installed: Decimal,
    basis: QuantityBasis,
    scope: str,
    policy: TakeoffPolicy,
    refs: list[str],
) -> QuantityLine:
    trace = TraceSink("count")
    trace.operand("count", installed)
    return _finish_line(
        room,
        family=family,
        unit=unit,
        installed=installed,
        basis=basis,
        scope=scope,
        policy=policy,
        trace=trace,
        refs=refs,
        depends=[],
        complete=True,
    )


def _finish_line(
    room: RoomInput,
    *,
    family: WorkFamily,
    unit: QtyUnit,
    installed: Decimal | None,
    basis: QuantityBasis,
    scope: str,
    policy: TakeoffPolicy,
    trace: TraceSink,
    refs: list[str],
    depends: list[str],
    complete: bool,
    extra: dict[str, Decimal | None] | None = None,
) -> QuantityLine:
    if extra:
        for key, value in extra.items():
            trace.operand(key, value)
    purchasing = _purchasing(installed, family, unit, policy, trace)
    line_id = f"{room.space_key}.{family}"
    if family == "wall_cladding" and depends:
        line_id = f"{room.space_key}.{family}.{depends[0].replace(':', '-')}"
    if family == "aluminum" and unit == "lm":
        line_id = f"{room.space_key}.aluminum.lm"
    return QuantityLine(
        line_id=line_id,
        family=family,
        room_key=room.space_key,
        unit=unit,
        installed=installed,
        purchasing=purchasing,
        basis=basis,
        scope=scope,  # type: ignore[arg-type]
        source_refs=refs,
        depends_on=depends,
        expression=trace.expression,
        operands=trace.operands,
        steps=trace.steps,
        trace_status=trace.status(complete),
        notes=trace.joined_notes(),
    )


def _purchasing(
    installed: Decimal | None,
    family: WorkFamily,
    unit: QtyUnit,
    policy: TakeoffPolicy,
    trace: TraceSink,
) -> Decimal | None:
    if installed is None:
        return None
    if unit in {"count", "lump_sum"}:
        return installed
    waste = policy.waste.rates.get(family)
    if waste is None:
        trace.note("purchasing omitted; waste % not provided")
        return None
    value = quantize_qty(installed * (Decimal("1") + waste))
    trace.step("purchasing", value, installed=installed, waste=waste)
    return value


def _has_surface(room: RoomInput, family: WorkFamily) -> bool:
    return any(surface.family == family for surface in room.surfaces)


def _surfaces(room: RoomInput, family: WorkFamily) -> list[SurfaceInput]:
    return [surface for surface in room.surfaces if surface.family == family]


def _coverage(room: RoomInput, family: WorkFamily) -> Decimal | None:
    surfaces = _surfaces(room, family)
    if not surfaces:
        return Decimal("1")
    total = Decimal("0")
    for surface in surfaces:
        total += surface.coverage if surface.coverage is not None else Decimal("1")
    return total


def _wall(room: RoomInput, wall_id: str | None) -> WallInput | None:
    if wall_id is None:
        return None
    for wall in room.walls:
        if wall.wall_id == wall_id:
            return wall
    return None
