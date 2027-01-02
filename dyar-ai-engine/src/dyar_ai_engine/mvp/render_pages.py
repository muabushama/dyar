"""Find true interior renders inside design PDFs and read their room dividers.

Design decks stamp transparent logos and ornaments on every page. Those overlays carry a
soft mask or repeat across pages; feeding them to vision yields meaningless features.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np
from pypdf import PdfReader

MIN_RENDER_SIDE = 200
MAX_IMAGES_ON_RENDER_PAGE = 6
MAX_TEXT_ON_RENDER_PAGE = 120
REPEATED_OVERLAY_PAGES = 3
MIN_DECK_RENDERS = 8

_SECTION_ROOMS: tuple[tuple[str, str], ...] = (
    ("bathroom", "bathroom"),
    ("toilet", "bathroom"),
    ("حمام", "bathroom"),
    ("kitchen", "kitchen"),
    ("مطبخ", "kitchen"),
    ("bedroom", "bedroom"),
    ("dressing", "bedroom"),
    ("غرفة نوم", "bedroom"),
    ("living", "living"),
    ("reception", "living"),
    ("dining", "living"),
    ("salon", "living"),
    ("ريسبشن", "living"),
    ("corridor", "corridor"),
    ("lobby", "corridor"),
    ("terrace", "terrace"),
    ("roof", "terrace"),
)


@dataclass(eq=False)
class RenderImage:
    page_index: int
    image: np.ndarray
    digest: str
    section: str | None = None
    section_rooms: tuple[str, ...] = ()


@dataclass
class RenderDeck:
    page_count: int
    renders: list[RenderImage] = field(default_factory=list)
    overlays_skipped: int = 0
    sections: list[str] = field(default_factory=list)

    @property
    def is_design_deck(self) -> bool:
        return (
            len(self.renders) >= MIN_DECK_RENDERS and len(self.renders) * 2 >= self.page_count
        )


def rooms_from_label(label: str) -> tuple[str, ...]:
    folded = label.casefold()
    found: list[str] = []
    for token, room in _SECTION_ROOMS:
        if token in folded and room not in found:
            found.append(room)
    return tuple(found)


def load_render_deck(path: Path) -> RenderDeck:
    reader = PdfReader(str(path), strict=False)
    deck = RenderDeck(page_count=len(reader.pages))
    section: str | None = None
    rooms: tuple[str, ...] = ()
    candidates: list[RenderImage] = []
    for index, page in enumerate(reader.pages):
        refs = _raster_refs(page)
        if len(refs) > MAX_IMAGES_ON_RENDER_PAGE:
            continue
        try:
            text = " ".join((page.extract_text() or "").split())
        except Exception:
            # Dense vector plans exceed pypdf's parsing budget; they are not render pages.
            continue
        if len(text) > MAX_TEXT_ON_RENDER_PAGE:
            continue
        labelled = rooms_from_label(text)
        if labelled:
            section, rooms = text, labelled
            deck.sections.append(text)
        for item in page.images:
            reference = item.indirect_reference
            source = reference.get_object() if reference is not None else {}
            if "/SMask" in source:
                deck.overlays_skipped += 1
                continue
            decoded = cv2.imdecode(np.frombuffer(item.data, dtype=np.uint8), cv2.IMREAD_COLOR)
            if decoded is None or min(decoded.shape[:2]) < MIN_RENDER_SIDE:
                deck.overlays_skipped += 1
                continue
            candidates.append(
                RenderImage(
                    page_index=index,
                    image=decoded,
                    digest=hashlib.sha256(
                        str(decoded.shape).encode() + decoded.tobytes()
                    ).hexdigest(),
                    section=section,
                    section_rooms=rooms,
                )
            )
    pages_per_digest = Counter(
        digest for digest, _ in {(item.digest, item.page_index) for item in candidates}
    )
    seen: set[str] = set()
    for item in candidates:
        if pages_per_digest[item.digest] >= REPEATED_OVERLAY_PAGES:
            deck.overlays_skipped += 1
            continue
        if item.digest in seen:
            continue
        seen.add(item.digest)
        deck.renders.append(item)
    return deck


def find_design_deck(paths: list[Path]) -> tuple[Path, RenderDeck] | None:
    """Content-based: render decks are often named like ordinary project PDFs."""
    best: tuple[Path, RenderDeck] | None = None
    for path in paths:
        try:
            deck = load_render_deck(path)
        except Exception:
            continue
        if deck.is_design_deck and (best is None or len(deck.renders) > len(best[1].renders)):
            best = (path, deck)
    return best


def _raster_refs(page) -> list[object]:
    try:
        return list(page.images.keys())
    except Exception:
        return []
