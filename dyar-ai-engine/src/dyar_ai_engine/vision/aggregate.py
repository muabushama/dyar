"""Aggregate multi-view rooms. Count each visible family once per space."""

from __future__ import annotations

from dyar_ai_engine.vision.types import DesignFeature, RenderView, RoomVision, SectionClass


def rooms_from_views(views: list[RenderView]) -> list[RoomVision]:
    grouped: dict[str, RoomVision] = {}
    for view in views:
        room = grouped.get(view.room_key)
        if room is None:
            room = RoomVision(room_key=view.room_key, section=view.section)
            grouped[view.room_key] = room
        if view.page_index not in room.page_indexes:
            room.page_indexes.append(view.page_index)
        if view.view_id not in room.view_ids:
            room.view_ids.append(view.view_id)
        room.section = _prefer_section(room.section, view.section)
    return list(grouped.values())


def dedupe_features(features: list[DesignFeature]) -> list[DesignFeature]:
    """One row per (room_key, family). Furniture stays out of contract scope."""
    unique: dict[tuple[str, str], DesignFeature] = {}
    for item in features:
        if item.family == "furniture":
            item.in_contract_scope = None
        key = (item.room_key, item.family)
        existing = unique.get(key)
        if existing is None:
            unique[key] = item
            continue
        for view_id in item.view_ids:
            if view_id not in existing.view_ids:
                existing.view_ids.append(view_id)
        for note in item.evidence:
            if note not in existing.evidence:
                existing.evidence.append(note)
    return list(unique.values())


def _prefer_section(current: SectionClass, incoming: SectionClass) -> SectionClass:
    if current == "other":
        return incoming
    return current
