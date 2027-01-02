"""Read documents with the existing extractor and keep where each value came from."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.estimator.intake import StagedFile
from dyar_ai_engine.estimator.types import (
    AreaReading,
    DocumentAnalysis,
    RoomReading,
    VisualRoom,
    VisualStatus,
)
from dyar_ai_engine.mvp.infer import InferenceContext, extract_inference
from dyar_ai_engine.mvp.render_pages import RenderDeck, load_render_deck
from dyar_ai_engine.mvp.vision_semantic import (
    ObservationCache,
    VisionEvidence,
    observe_deck,
    summarize_semantic,
)

# extract_inference reads this many pages of each PDF.
EXTRACTOR_PAGE_LIMIT = 16
_AREAS = (
    ("indoor_area_m2", "indoor"),
    ("outdoor_area_m2", "outdoor"),
    ("roof_area_m2", "roof"),
)
_LIST_FIELDS = (
    "room_names",
    "room_types",
    "dimension_texts",
    "design_families",
    "scope_families",
    "finish_tokens",
)


def read_documents(
    staged: list[StagedFile],
) -> tuple[InferenceContext, DocumentAnalysis, list[StagedFile]]:
    merged = InferenceContext()
    analysis = DocumentAnalysis()
    updated: list[StagedFile] = []
    conflicts: set[str] = set()
    for item in staged:
        document = item.document
        if document.role == "price_book":
            updated.append(item)
            continue
        context = _read_one(item)
        name = document.display_name
        read = None if document.pages is None else min(document.pages, EXTRACTOR_PAGE_LIMIT)
        updated.append(
            StagedFile(document.model_copy(update={"pages_read": read}), item.path, item.md5)
        )
        for attribute, kind in _AREAS:
            value = getattr(context, attribute)
            if value is None:
                continue
            analysis.areas.append(AreaReading(kind=kind, value_m2=value, document=name))
            known = getattr(merged, attribute)
            if known is not None and known != value:
                conflicts.add(kind)
        for room in context.room_names:
            analysis.rooms.append(RoomReading(label=room, document=name))
        for text in dict.fromkeys(context.dimension_texts):
            analysis.dimensions.append(RoomReading(label=text, document=name))
        for family in context.scope_families:
            sources = analysis.finishes.setdefault(family, [])
            if name not in sources:
                sources.append(name)
        if not context.blob.strip():
            analysis.warnings.append(f"لا يوجد نص قابل للقراءة في «{name}».")
        if read is not None and document.pages and document.pages > read:
            analysis.warnings.append(
                f"تمت قراءة نصوص أول {read} صفحة فقط من أصل {document.pages} في «{name}»."
            )
        _merge(merged, context)
    roles = {item.document.role for item in staged}
    merged.missing = [] if "drawing" in roles else ["2d_drawing"]
    for attribute in ("indoor_area_m2", "outdoor_area_m2", "roof_area_m2", "property_type"):
        if getattr(merged, attribute) is None:
            merged.missing.append(attribute)
    if "design" not in roles:
        analysis.missing.append("interior_design")
    analysis.missing.extend(merged.missing)
    analysis.property_type = merged.property_type
    analysis.room_types = list(merged.room_types)
    analysis.printed_scale = merged.printed_scale
    analysis.rooms = analysis.rooms[:80]
    analysis.dimensions = analysis.dimensions[:80]
    for kind in sorted(conflicts):
        analysis.warnings.append(f"area_conflict:{kind}")
    return merged, analysis, updated


def _read_one(item: StagedFile) -> InferenceContext:
    role = item.document.role
    path = item.path
    return extract_inference(
        info=path if role in {"info", "spec"} else None,
        drawing=path if role == "drawing" else None,
        design=path if role == "design" else None,
    )


def _merge(target: InferenceContext, source: InferenceContext) -> None:
    """Same result as one sequential read: first value wins, lists are unions."""
    for name in ("indoor_area_m2", "outdoor_area_m2", "roof_area_m2", "property_type"):
        if getattr(target, name) is None:
            setattr(target, name, getattr(source, name))
    if source.printed_scale is not None:
        target.printed_scale = source.printed_scale
    _merge_drawing(target, source)
    for name in _LIST_FIELDS:
        merged = list(dict.fromkeys([*getattr(target, name), *getattr(source, name)]))
        setattr(target, name, merged)
    target.blob = f"{target.blob}\n{source.blob}".strip()
    target.observations.extend(source.observations)
    target.sources_checked.extend(
        entry for entry in source.sources_checked if not entry.endswith(":absent")
    )
    rooms = len(target.room_types) or len(target.room_names)
    target.room_count = max(target.room_count or 0, source.room_count or 0, rooms) or None


def _merge_drawing(target: InferenceContext, source: InferenceContext) -> None:
    drawn = target.drawing
    incoming = source.drawing
    drawn.rooms = list(dict.fromkeys([*drawn.rooms, *incoming.rooms]))
    drawn.dimension_count += incoming.dimension_count
    drawn.notes.extend(note for note in incoming.notes if note not in drawn.notes)
    if drawn.written_unit is None:
        drawn.written_unit = incoming.written_unit
    for name in (
        "floor_area_m2",
        "ceiling_area_m2",
        "wall_area_m2",
        "perimeter_m",
        "door_count",
        "window_count",
    ):
        if getattr(drawn, name) is None:
            setattr(drawn, name, getattr(incoming, name))


def saved_visual_evidence(
    staged: list[StagedFile], artifact_root: Path
) -> tuple[list[VisualStatus], VisionEvidence | None]:
    """Reads saved observations only. Long inference is never started from here."""
    cache = ObservationCache(artifact_root)
    statuses: list[VisualStatus] = []
    best: tuple[int, VisionEvidence] | None = None
    for item in staged:
        if item.document.role != "design":
            continue
        try:
            deck = load_render_deck(item.path)
        except Exception:
            deck = RenderDeck(page_count=0)
        found, failures = observe_deck(deck, cache=cache, client=None)
        status = VisualStatus(
            document=item.document.display_name,
            renders=len(deck.renders),
            analysed=len(found),
        )
        if found:
            evidence = summarize_semantic(found, complete=failures == 0)
            status.present = evidence.present
            status.rooms = [
                VisualRoom(
                    label=room.label,
                    pages=room.pages,
                    present=[name for name, level in room.features.items() if level == "present"],
                    uncertain=[
                        name for name, level in room.features.items() if level == "uncertain"
                    ],
                    from_document=room.label_source == "document_divider",
                )
                for room in evidence.rooms
            ]
            if status.complete and (best is None or len(found) > best[0]):
                best = (len(found), evidence)
        statuses.append(status)
    return statuses, best[1] if best else None
