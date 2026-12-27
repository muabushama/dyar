"""Room and section classification from page text. No geometry invention."""

from __future__ import annotations

from dyar_ai_engine.vision.types import SectionClass

_ROOMS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("bathroom", ("bathroom", "bath ", "حمام", "toilet", "wc")),
    ("kitchen", ("kitchen", "مطبخ")),
    ("bedroom", ("bedroom", "master bedroom", "غرفة نوم")),
    ("living", ("living", "lounge", "معيشة", "salon")),
)

_SECTIONS: tuple[tuple[SectionClass, tuple[str, ...]], ...] = (
    ("elevation", ("elevation", "واجهة")),
    ("detail", ("detail", "close-up", "تفصيل")),
    ("perspective", ("perspective", "3d view", "render", "منظور")),
)


def classify_room(text: str) -> str:
    blob = text.casefold()
    for room, tokens in _ROOMS:
        if any(token in blob for token in tokens):
            return room
    return "unspecified"


def classify_section(text: str) -> SectionClass:
    blob = text.casefold()
    for section, tokens in _SECTIONS:
        if any(token in blob for token in tokens):
            return section
    return "other"
