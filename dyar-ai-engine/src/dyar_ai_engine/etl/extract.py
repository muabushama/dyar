"""Tabular extraction with HoldoutGuard. Never opens holdout target workbooks."""

from __future__ import annotations

from decimal import Decimal
from math import isfinite
from typing import Any

from openpyxl import load_workbook

from dyar_ai_engine.audit.identity import ProjectFile, ProjectRecord
from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.etl.headers import (
    DESCRIPTION,
    FINISH,
    HEIGHT,
    KIND,
    LENGTH,
    NAME,
    QTY,
    ROOM,
    UNIT,
    WIDTH,
    cell_a1,
    find_column,
    header_map,
    header_row,
    repeated_header_policy,
)
from dyar_ai_engine.etl.ids import stable_id
from dyar_ai_engine.etl.layout import SheetLayout, classify_row, detect_layout
from dyar_ai_engine.etl.safe_calc import SheetCalc
from dyar_ai_engine.etl.tables import CanonicalBundle
from dyar_ai_engine.etl.taxonomy import (
    catalog_key,
    classify_family,
    extract_spec,
    normalize_description,
    normalize_unit,
)
from dyar_ai_engine.schema.canonical import (
    Allocation,
    BoqCatalogRow,
    ContractedQuantityRow,
    DesignFeatureRow,
    DocumentRow,
    DrawingPageRow,
    ExecutedQuantityRow,
    MaterialRow,
    OpeningRow,
    PaymentCertificateRow,
    PaymentRow,
    PriceHistoryRow,
    ProjectRow,
    RoomDimensionRow,
    RoomRow,
    SplitLabel,
    VariationRow,
)
from dyar_ai_engine.schema.source import SourceRef
from dyar_ai_engine.schema.values import ObservedDecimal, Presence, parse_observed


def split_for(record: ProjectRecord) -> SplitLabel:
    if record.holdout:
        return "holdout"
    if record.duplicate_of:
        return "duplicate"
    return "development"


def extract_projects(records: list[ProjectRecord], bundle: CanonicalBundle) -> None:
    for record in records:
        bundle.projects.append(
            ProjectRow(
                anon_id=record.anon_id,
                relative_path="" if record.holdout else record.relative_path,
                split=split_for(record),
                complete=record.complete,
                duplicate_of=record.duplicate_of,
                has_post_construction_docs=any(item.post_construction for item in record.files),
            )
        )


def extract_documents(records: list[ProjectRecord], bundle: CanonicalBundle) -> None:
    for record in records:
        split = split_for(record)
        for item in record.files:
            doc_id = stable_id(record.anon_id, item.relative_path, prefix="doc")
            source = SourceRef(
                document_id=doc_id,
                original_name=item.path.name,
                source_uri=item.relative_path,
                sha256=item.sha256,
            )
            bundle.documents.append(
                DocumentRow(
                    document_id=doc_id,
                    anon_id=record.anon_id,
                    role=str(item.role),
                    original_name=item.path.name,
                    mime_type=item.mime_type,
                    sha256=item.sha256,
                    size=item.size,
                    post_construction=item.post_construction,
                    split=split,
                    source=source,
                )
            )
            if item.role in {FileRole.PDF_2D, FileRole.PDF_3D}:
                _drawing_pages(bundle, record, item, doc_id, source, split)


def _drawing_pages(
    bundle: CanonicalBundle,
    record: ProjectRecord,
    item: ProjectFile,
    doc_id: str,
    source: SourceRef,
    split: SplitLabel,
) -> None:
    from pypdf import PdfReader

    try:
        reader = PdfReader(str(item.path))
        pages = len(reader.pages)
        width = height = None
        if pages:
            box = reader.pages[0].mediabox
            width = float(box.width)
            height = float(box.height)
    except Exception:
        pages = 1
        width = height = None
    for index in range(pages):
        page_source = source.model_copy(update={"page": index + 1})
        bundle.drawing_pages.append(
            DrawingPageRow(
                page_id=stable_id(doc_id, str(index), prefix="page"),
                document_id=doc_id,
                anon_id=record.anon_id,
                page_index=index + 1,
                width_pt=width,
                height_pt=height,
                split=split,
                source=page_source,
            )
        )


def extract_workbooks(
    records: list[ProjectRecord],
    bundle: CanonicalBundle,
    guard: HoldoutGuard,
) -> None:
    bundle.repeated_headers = repeated_header_policy()
    catalog: dict[str, BoqCatalogRow] = {}
    rooms_index: dict[tuple[str, str], str] = {}
    role_order = {FileRole.SCHEDULE: 0, FileRole.BOQ: 1, FileRole.XLSX_CERTIFICATE: 2}
    for record in records:
        split = split_for(record)
        files = sorted(
            record.files,
            key=lambda item: role_order.get(item.role, 9),
        )
        for item in files:
            if item.role not in {
                FileRole.BOQ,
                FileRole.XLSX_CERTIFICATE,
                FileRole.SCHEDULE,
            }:
                continue
            if guard.is_holdout_target(item.path):
                bundle.skipped_holdout_targets += 1
                continue
            doc_id = stable_id(record.anon_id, item.relative_path, prefix="doc")
            workbook = guard.open_workbook(
                item.path, lambda path: load_workbook(path, data_only=False)
            )
            cached = None
            try:
                cached = guard.open_workbook(
                    item.path,
                    lambda path: load_workbook(path, data_only=True, read_only=True),
                )
            except Exception:
                cached = None
            try:
                for sheet in workbook.worksheets:
                    cache_sheet = None
                    if cached is not None and sheet.title in cached.sheetnames:
                        cache_sheet = cached[sheet.title]
                    calc = SheetCalc(sheet, cache_sheet)
                    args = (
                        bundle,
                        record,
                        item,
                        doc_id,
                        sheet,
                        split,
                        rooms_index,
                        catalog,
                        calc,
                    )
                    if item.role is FileRole.SCHEDULE:
                        _extract_schedule(*args)
                    elif item.role is FileRole.BOQ:
                        _extract_boq(*args)
                    else:
                        _extract_certificate(*args)
            finally:
                workbook.close()
                if cached is not None:
                    cached.close()
    _collapse_certificate_observations(bundle)
    bundle.boq_catalog.extend(sorted(catalog.values(), key=lambda row: row.catalog_key))


def _source(item: ProjectFile, doc_id: str, sheet: Any, cell: str | None) -> SourceRef:
    return SourceRef(
        document_id=doc_id,
        original_name=item.path.name,
        source_uri=item.relative_path,
        worksheet=str(sheet.title),
        cell=cell,
        sha256=item.sha256,
    )


def _ensure_catalog(
    catalog: dict[str, BoqCatalogRow],
    *,
    family: str,
    spec: str,
    unit: str,
    description_normalized: str,
    synthetic: bool,
) -> str:
    key = catalog_key(family, spec, unit, description_normalized)
    catalog.setdefault(
        key,
        BoqCatalogRow(
            catalog_key=key,
            family=family,
            spec=spec,
            description_normalized=description_normalized,
            unit=unit,
            match_status="synthetic" if synthetic else "unmatched",
        ),
    )
    return key


def _allocation_and_room(
    rooms_index: dict[tuple[str, str], str],
    anon_id: str,
    room_name: str,
) -> tuple[Allocation, str | None]:
    name = room_name.strip()
    if not name:
        return "project_scope", None
    room_id = rooms_index.get((anon_id, normalize_description(name)))
    if room_id is None:
        return "unallocated", None
    return "room", room_id


def _extract_boq(
    bundle: CanonicalBundle,
    record: ProjectRecord,
    item: ProjectFile,
    doc_id: str,
    sheet: Any,
    split: SplitLabel,
    rooms_index: dict[tuple[str, str], str],
    catalog: dict[str, BoqCatalogRow],
    calc: SheetCalc | None = None,
) -> None:
    calc = calc or SheetCalc(sheet)
    layout = detect_layout(sheet)
    desc_c = layout.description_col()
    if desc_c is None:
        headers = header_map(sheet)
        desc_c = find_column(headers, DESCRIPTION)
        qty_c = find_column(headers, QTY)
        unit_c = find_column(headers, UNIT)
        room_c = find_column(headers, ROOM)
        start = header_row(headers) + 1
        columns: dict[str, int] = {}
        if desc_c:
            columns["description"] = desc_c
        if qty_c:
            columns["qty"] = qty_c
        if unit_c:
            columns["unit"] = unit_c
        if room_c:
            columns["room"] = room_c
        layout = SheetLayout(header_idx=start - 1, columns=columns)
        if desc_c is None:
            return
    for row in range(layout.header_idx + 1, sheet.max_row + 1):
        parsed = _parse_item_row(sheet, layout, row, calc)
        if parsed is None:
            continue
        text, unit_original, unit, kind = parsed
        if kind != "item":
            continue
        family = classify_family(text)
        spec = extract_spec(text)
        normalized = normalize_description(text)
        key = _ensure_catalog(
            catalog,
            family=family,
            spec=spec,
            unit=unit,
            description_normalized=normalized,
            synthetic=bundle.synthetic,
        )
        room_c = layout.col("room")
        room_name = str(sheet.cell(row, room_c).value or "") if room_c else ""
        allocation, room_id = _allocation_and_room(rooms_index, record.anon_id, room_name)
        qty_c = layout.contracted_col() or layout.col("qty")
        qty = layout.contracted(calc, qty_c, row)
        source = _source(item, doc_id, sheet, cell_a1(qty_c or desc_c, row))
        bundle.contracted_quantities.append(
            ContractedQuantityRow(
                line_id=stable_id(record.anon_id, key, str(row), prefix="cq"),
                anon_id=record.anon_id,
                catalog_key=key,
                room_id=room_id,
                quantity=qty,
                allocation=allocation,
                split=split,
                source=source,
            )
        )
        bundle.materials.append(
            MaterialRow(
                material_id=stable_id(record.anon_id, key, prefix="mat"),
                anon_id=record.anon_id,
                family=family,
                spec=spec,
                description_original=text,
                description_normalized=normalized,
                unit=unit,
                unit_original=unit_original,
                catalog_key=key,
                split=split,
                source=source,
            )
        )


def _extract_certificate(
    bundle: CanonicalBundle,
    record: ProjectRecord,
    item: ProjectFile,
    doc_id: str,
    sheet: Any,
    split: SplitLabel,
    rooms_index: dict[tuple[str, str], str],
    catalog: dict[str, BoqCatalogRow],
    calc: SheetCalc | None = None,
) -> None:
    calc = calc or SheetCalc(sheet)
    layout = detect_layout(sheet)
    desc_c = layout.description_col()
    if desc_c is None:
        return
    cert_id = stable_id(record.anon_id, item.relative_path, prefix="cert")
    calculated_total = None
    calculated_ok = True
    item_count = 0
    for row in range(layout.header_idx + 1, sheet.max_row + 1):
        parsed = _parse_item_row(sheet, layout, row, calc)
        if parsed is None:
            continue
        text, unit_original, unit, kind = parsed
        if kind != "item":
            continue
        item_count += 1
        family = classify_family(text)
        spec = extract_spec(text)
        normalized = normalize_description(text)
        key = _ensure_catalog(
            catalog,
            family=family,
            spec=spec,
            unit=unit,
            description_normalized=normalized,
            synthetic=bundle.synthetic,
        )
        room_c = layout.col("room")
        room_name = str(sheet.cell(row, room_c).value or "") if room_c else ""
        allocation, room_id = _allocation_and_room(rooms_index, record.anon_id, room_name)
        contract_c = layout.contracted_col()
        executed_c = layout.executed_col()
        qty = layout.executed(calc, executed_c, row)
        source = _source(item, doc_id, sheet, cell_a1(executed_c or desc_c, row))
        if contract_c or layout.contract_unresolved:
            bundle.contracted_quantities.append(
                ContractedQuantityRow(
                    line_id=stable_id(
                        record.anon_id, key, str(row), item.relative_path, prefix="cq"
                    ),
                    anon_id=record.anon_id,
                    catalog_key=key,
                    room_id=room_id,
                    quantity=layout.contracted(calc, contract_c, row),
                    allocation=allocation,
                    split=split,
                    source=_source(item, doc_id, sheet, cell_a1(contract_c or desc_c, row)),
                )
            )
        if executed_c or layout.executed_unresolved:
            bundle.executed_quantities.append(
                ExecutedQuantityRow(
                    line_id=stable_id(
                        record.anon_id, key, str(row), item.relative_path, prefix="eq"
                    ),
                    anon_id=record.anon_id,
                    catalog_key=key,
                    room_id=room_id,
                    quantity=qty,
                    allocation=allocation,
                    split=split,
                    source=source,
                )
            )
        rate_c = layout.rate_col()
        amount = calc.observed( rate_c, row)
        date_c = layout.col("date")
        date_raw = sheet.cell(row, date_c).value if date_c else None
        date_text = None if date_raw is None else str(date_raw).strip() or None
        if amount.presence in {Presence.PRESENT, Presence.ZERO, Presence.MISSING}:
            bundle.price_history.append(
                PriceHistoryRow(
                    price_id=stable_id(
                        record.anon_id, key, str(row), item.relative_path, prefix="px"
                    ),
                    anon_id=record.anon_id,
                    catalog_key=key,
                    amount=amount,
                    price_date_original=date_text,
                    split=split,
                    source=_source(item, doc_id, sheet, cell_a1(rate_c or desc_c, row)),
                )
            )
        material_c = layout.col("material_cost")
        labor_c = layout.col("labor_cost")
        if material_c:
            material = calc.observed( material_c, row)
            if material.presence is not Presence.MISSING:
                bundle.price_history.append(
                    PriceHistoryRow(
                        price_id=stable_id(record.anon_id, key, str(row), "material", prefix="pxm"),
                        anon_id=record.anon_id,
                        catalog_key=f"{key}|material",
                        amount=material,
                        price_date_original=date_text,
                        split=split,
                        source=_source(item, doc_id, sheet, cell_a1(material_c, row)),
                    )
                )
        if labor_c:
            labor = calc.observed( labor_c, row)
            if labor.presence is not Presence.MISSING:
                bundle.price_history.append(
                    PriceHistoryRow(
                        price_id=stable_id(record.anon_id, key, str(row), "labor", prefix="pxl"),
                        anon_id=record.anon_id,
                        catalog_key=f"{key}|labor",
                        amount=labor,
                        price_date_original=date_text,
                        split=split,
                        source=_source(item, doc_id, sheet, cell_a1(labor_c, row)),
                    )
                )
        var_c = layout.col("variation")
        if var_c and sheet.cell(row, var_c).value not in (None, "", 0, "0"):
            bundle.variations.append(
                VariationRow(
                    variation_id=stable_id(
                        record.anon_id, str(row), item.relative_path, prefix="var"
                    ),
                    anon_id=record.anon_id,
                    description_original=text,
                    quantity=qty,
                    amount=calc.observed( var_c, row),
                    split=split,
                    source=_source(item, doc_id, sheet, cell_a1(var_c, row)),
                )
            )
        paid_c = layout.col("paid")
        if paid_c:
            paid = calc.observed( paid_c, row)
            if paid.presence is not Presence.MISSING:
                bundle.payments.append(
                    PaymentRow(
                        payment_id=stable_id(
                            record.anon_id, str(row), item.relative_path, prefix="pay"
                        ),
                        certificate_id=cert_id,
                        anon_id=record.anon_id,
                        amount=paid,
                        split=split,
                        source=_source(item, doc_id, sheet, cell_a1(paid_c, row)),
                    )
                )
        line_amount = _independent_line_amount(qty, amount)
        if line_amount is None:
            calculated_ok = False
        elif calculated_ok:
            if calculated_total is None:
                calculated_total = line_amount
            else:
                calculated_total = calculated_total + line_amount
    cert_total = parse_observed(None)
    if calculated_ok and calculated_total is not None and item_count:
        cert_total = parse_observed(calculated_total)
    bundle.payment_certificates.append(
        PaymentCertificateRow(
            certificate_id=cert_id,
            anon_id=record.anon_id,
            document_id=doc_id,
            total=cert_total,
            split=split,
            source=_source(
                item, doc_id, sheet, cell_a1(layout.line_total_col(), layout.header_idx)
            ),
        )
    )


def _extract_schedule(
    bundle: CanonicalBundle,
    record: ProjectRecord,
    item: ProjectFile,
    doc_id: str,
    sheet: Any,
    split: SplitLabel,
    rooms_index: dict[tuple[str, str], str],
    catalog: dict[str, BoqCatalogRow],
    calc: SheetCalc | None = None,
) -> None:
    calc = calc or SheetCalc(sheet)
    headers = header_map(sheet)
    name_c = find_column(headers, NAME) or find_column(headers, ROOM)
    if name_c is None:
        return
    length_c = find_column(headers, LENGTH)
    width_c = find_column(headers, WIDTH)
    height_c = find_column(headers, HEIGHT)
    unit_c = find_column(headers, UNIT)
    kind_c = find_column(headers, KIND)
    finish_c = find_column(headers, FINISH)
    title = str(sheet.title).casefold()
    openings_sheet = "open" in title or "فتح" in title
    for row in range(header_row(headers) + 1, sheet.max_row + 1):
        raw_name = sheet.cell(row, name_c).value
        if raw_name is None or str(raw_name).strip() == "":
            continue
        name_original = str(raw_name).strip()
        name_norm = normalize_description(name_original)
        room_id = rooms_index.get((record.anon_id, name_norm))
        source = _source(item, doc_id, sheet, cell_a1(name_c, row))
        if room_id is None:
            room_id = stable_id(record.anon_id, name_norm, prefix="room")
            rooms_index[(record.anon_id, name_norm)] = room_id
            bundle.rooms.append(
                RoomRow(
                    room_id=room_id,
                    anon_id=record.anon_id,
                    name_original=name_original,
                    name_normalized=name_norm,
                    split=split,
                    source=source,
                )
            )
        unit_original = str(sheet.cell(row, unit_c).value or "m").strip() if unit_c else "m"
        if openings_sheet or (kind_c and sheet.cell(row, kind_c).value):
            kind_original = str(sheet.cell(row, kind_c).value or "").strip() if kind_c else ""
            if kind_original or openings_sheet:
                bundle.openings.append(
                    OpeningRow(
                        opening_id=stable_id(room_id, str(row), prefix="op"),
                        room_id=room_id,
                        anon_id=record.anon_id,
                        kind_original=kind_original,
                        kind_normalized=normalize_description(kind_original) or "opening",
                        width=calc.observed( width_c, row),
                        height=calc.observed( height_c, row),
                        unit=normalize_unit(unit_original),
                        split=split,
                        source=source,
                    )
                )
                continue
        bundle.room_dimensions.append(
            RoomDimensionRow(
                dimension_id=stable_id(room_id, str(row), prefix="dim"),
                room_id=room_id,
                anon_id=record.anon_id,
                length=calc.observed( length_c, row),
                width=calc.observed( width_c, row),
                height=calc.observed( height_c, row),
                unit=normalize_unit(unit_original),
                unit_original=unit_original,
                split=split,
                source=source,
            )
        )
        if finish_c and sheet.cell(row, finish_c).value:
            finish = str(sheet.cell(row, finish_c).value).strip()
            family = classify_family(finish)
            spec = extract_spec(finish)
            unit = normalize_unit("m2")
            key = _ensure_catalog(
                catalog,
                family=family,
                spec=spec,
                unit=unit,
                description_normalized=normalize_description(finish),
                synthetic=bundle.synthetic,
            )
            bundle.design_features.append(
                DesignFeatureRow(
                    feature_id=stable_id(room_id, finish, prefix="feat"),
                    anon_id=record.anon_id,
                    room_id=room_id,
                    family=family,
                    notes_original=finish,
                    split=split,
                    source=source,
                )
            )
            bundle.materials.append(
                MaterialRow(
                    material_id=stable_id(record.anon_id, key, prefix="mat"),
                    anon_id=record.anon_id,
                    family=family,
                    spec=spec,
                    description_original=finish,
                    description_normalized=normalize_description(finish),
                    unit=unit,
                    unit_original="m2",
                    catalog_key=key,
                    split=split,
                    source=source,
                )
            )


def _parse_item_row(
    sheet: Any, layout: SheetLayout, row: int, calc: SheetCalc | None = None
) -> tuple[str, str, str, str] | None:
    calc = calc or SheetCalc(sheet)
    desc_c = layout.description_col()
    if desc_c is None:
        return None
    original = sheet.cell(row, desc_c).value
    if original is None or str(original).strip() == "":
        return None
    text = str(original).strip()
    if text.startswith("="):
        return None
    unit_c = layout.unit_col()
    unit_original = str(sheet.cell(row, unit_c).value or "").strip() if unit_c else ""
    unit = normalize_unit(unit_original)
    qty_c = layout.executed_col() or layout.contracted_col() or layout.col("qty")
    qty = calc.observed( qty_c, row)
    has_quantity = qty.presence in {Presence.PRESENT, Presence.ZERO}
    kind = classify_row(description=text, unit=unit_original, has_quantity=has_quantity)
    if kind == "skip":
        return None
    return text, unit_original, unit, kind


def _independent_line_amount(qty: ObservedDecimal, rate: ObservedDecimal):
    if qty.presence is Presence.ZERO or rate.presence is Presence.ZERO:
        return Decimal("0")
    if qty.presence is Presence.PRESENT and rate.presence is Presence.PRESENT:
        if qty.value is None or rate.value is None:
            return None
        return qty.value * rate.value
    return None


def _collapse_certificate_observations(bundle: CanonicalBundle) -> None:
    """Keep one executed observation per project item; prefer final certificates."""
    ranked: dict[tuple[str, str], ExecutedQuantityRow] = {}
    scores: dict[tuple[str, str], int] = {}
    order: list[tuple[str, str]] = []
    for row in bundle.executed_quantities:
        key = (row.anon_id, row.catalog_key)
        uri = (row.source.source_uri or "").casefold()
        score = 2 if any(token in uri for token in ("ختامي", "final", "ختام")) else 1
        if key not in ranked:
            ranked[key] = row
            scores[key] = score
            order.append(key)
            continue
        if score >= scores[key]:
            ranked[key] = row
            scores[key] = score
    bundle.executed_quantities = [ranked[key] for key in order]


def _cell_observed(sheet: Any, column: int | None, row: int) -> ObservedDecimal:
    if not column:
        return parse_observed(None)
    cell = sheet.cell(row, column)
    value = cell.value
    if isinstance(value, str) and value.startswith("="):
        return ObservedDecimal(presence=Presence.UNKNOWN, original="excel-formula")
    if isinstance(value, float):
        if not isfinite(value):
            return ObservedDecimal(presence=Presence.UNKNOWN, original="excel-nonfinite")
        # Stored numeric cells (data_only=False). Formulas stay strings above.
        return parse_observed(Decimal(str(value)))
    return parse_observed(value)


def allocate_project_scope_to_rooms(_bundle: CanonicalBundle) -> None:
    """Intentionally a no-op. Project-wide quantities stay unallocated."""
    return
