"""Tabular extraction with HoldoutGuard. Never opens holdout target workbooks."""

from __future__ import annotations

from typing import Any

from openpyxl import load_workbook

from dyar_ai_engine.audit.identity import ProjectFile, ProjectRecord
from dyar_ai_engine.audit.isolation import HoldoutGuard
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.etl.headers import (
    DATE,
    DESCRIPTION,
    FINISH,
    HEIGHT,
    KIND,
    LENGTH,
    NAME,
    PAID,
    QTY,
    RATE,
    ROOM,
    TOTAL,
    UNIT,
    VARIATION,
    WIDTH,
    cell_a1,
    find_column,
    header_map,
    header_row,
)
from dyar_ai_engine.etl.ids import stable_id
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
                relative_path=record.relative_path,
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
            try:
                for sheet in workbook.worksheets:
                    args = (bundle, record, item, doc_id, sheet, split, rooms_index, catalog)
                    if item.role is FileRole.SCHEDULE:
                        _extract_schedule(*args)
                    elif item.role is FileRole.BOQ:
                        _extract_boq(*args)
                    else:
                        _extract_certificate(*args)
            finally:
                workbook.close()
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
) -> str:
    key = catalog_key(family, spec, unit)
    catalog.setdefault(
        key,
        BoqCatalogRow(
            catalog_key=key,
            family=family,
            spec=spec,
            description_normalized=description_normalized,
            unit=unit,
            match_status="synthetic",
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
) -> None:
    headers = header_map(sheet)
    desc_c = find_column(headers, DESCRIPTION)
    qty_c = find_column(headers, QTY)
    unit_c = find_column(headers, UNIT)
    room_c = find_column(headers, ROOM)
    if desc_c is None:
        return
    for row in range(header_row(headers) + 1, sheet.max_row + 1):
        original = sheet.cell(row, desc_c).value
        if original is None or str(original).strip() == "":
            continue
        text = str(original).strip()
        unit_original = str(sheet.cell(row, unit_c).value or "").strip() if unit_c else ""
        unit = normalize_unit(unit_original)
        family = classify_family(text)
        spec = extract_spec(text)
        normalized = normalize_description(text)
        key = _ensure_catalog(
            catalog, family=family, spec=spec, unit=unit, description_normalized=normalized
        )
        room_name = str(sheet.cell(row, room_c).value or "") if room_c else ""
        allocation, room_id = _allocation_and_room(rooms_index, record.anon_id, room_name)
        qty = _cell_observed(sheet, qty_c, row)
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
) -> None:
    headers = header_map(sheet)
    desc_c = find_column(headers, DESCRIPTION)
    qty_c = find_column(headers, QTY)
    unit_c = find_column(headers, UNIT)
    rate_c = find_column(headers, RATE)
    total_c = find_column(headers, TOTAL)
    date_c = find_column(headers, DATE)
    paid_c = find_column(headers, PAID)
    room_c = find_column(headers, ROOM)
    var_c = find_column(headers, VARIATION)
    if desc_c is None:
        return
    cert_id = stable_id(record.anon_id, item.relative_path, prefix="cert")
    totals: list = []
    for row in range(header_row(headers) + 1, sheet.max_row + 1):
        original = sheet.cell(row, desc_c).value
        if original is None or str(original).strip() == "":
            continue
        text = str(original).strip()
        unit_original = str(sheet.cell(row, unit_c).value or "").strip() if unit_c else ""
        unit = normalize_unit(unit_original)
        family = classify_family(text)
        spec = extract_spec(text)
        normalized = normalize_description(text)
        key = _ensure_catalog(
            catalog, family=family, spec=spec, unit=unit, description_normalized=normalized
        )
        room_name = str(sheet.cell(row, room_c).value or "") if room_c else ""
        allocation, room_id = _allocation_and_room(rooms_index, record.anon_id, room_name)
        qty = _cell_observed(sheet, qty_c, row)
        source = _source(item, doc_id, sheet, cell_a1(qty_c or desc_c, row))
        bundle.executed_quantities.append(
            ExecutedQuantityRow(
                line_id=stable_id(record.anon_id, key, str(row), prefix="eq"),
                anon_id=record.anon_id,
                catalog_key=key,
                room_id=room_id,
                quantity=qty,
                allocation=allocation,
                split=split,
                source=source,
            )
        )
        amount = _cell_observed(sheet, rate_c, row)
        date_raw = sheet.cell(row, date_c).value if date_c else None
        date_text = None if date_raw is None else str(date_raw).strip() or None
        if amount.presence in {Presence.PRESENT, Presence.ZERO, Presence.MISSING}:
            bundle.price_history.append(
                PriceHistoryRow(
                    price_id=stable_id(record.anon_id, key, str(row), prefix="px"),
                    anon_id=record.anon_id,
                    catalog_key=key,
                    amount=amount,
                    price_date_original=date_text,
                    split=split,
                    source=_source(item, doc_id, sheet, cell_a1(rate_c or desc_c, row)),
                )
            )
        if var_c and sheet.cell(row, var_c).value not in (None, "", 0, "0"):
            bundle.variations.append(
                VariationRow(
                    variation_id=stable_id(record.anon_id, str(row), prefix="var"),
                    anon_id=record.anon_id,
                    description_original=text,
                    quantity=qty,
                    amount=_cell_observed(sheet, var_c, row),
                    split=split,
                    source=_source(item, doc_id, sheet, cell_a1(var_c, row)),
                )
            )
        if total_c:
            totals.append(_cell_observed(sheet, total_c, row))
        if paid_c:
            paid = _cell_observed(sheet, paid_c, row)
            if paid.presence is not Presence.MISSING:
                bundle.payments.append(
                    PaymentRow(
                        payment_id=stable_id(record.anon_id, str(row), prefix="pay"),
                        certificate_id=cert_id,
                        anon_id=record.anon_id,
                        amount=paid,
                        split=split,
                        source=_source(item, doc_id, sheet, cell_a1(paid_c, row)),
                    )
                )
    cert_total = totals[0] if len(totals) == 1 else parse_observed(None)
    if len(totals) > 1:
        cert_total = parse_observed(None)
    bundle.payment_certificates.append(
        PaymentCertificateRow(
            certificate_id=cert_id,
            anon_id=record.anon_id,
            document_id=doc_id,
            total=cert_total,
            split=split,
            source=_source(item, doc_id, sheet, cell_a1(total_c, 1) if total_c else "A1"),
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
) -> None:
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
                        width=_cell_observed(sheet, width_c, row),
                        height=_cell_observed(sheet, height_c, row),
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
                length=_cell_observed(sheet, length_c, row),
                width=_cell_observed(sheet, width_c, row),
                height=_cell_observed(sheet, height_c, row),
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


def _cell_observed(sheet: Any, column: int | None, row: int) -> ObservedDecimal:
    return parse_observed(sheet.cell(row, column).value if column else None)


def allocate_project_scope_to_rooms(_bundle: CanonicalBundle) -> None:
    """Intentionally a no-op. Project-wide quantities stay unallocated."""
    return
