"""Supported lighting and furniture symbols. Unknown marks stay unknown."""

from __future__ import annotations

from dyar_ai_engine.drawing.types import SymbolHit, TextSpan, VectorSegment

SUPPORTED_LIGHTING = frozenset(
    {"downlight", "spotlight", "wallwasher", "pendant", "lamp", "إنارة", "إضاءة"}
)
SUPPORTED_FURNITURE = frozenset({"sofa", "bed", "table", "chair", "كنبة", "سرير", "طاولة"})


def detect_symbols(spans: list[TextSpan], segments: list[VectorSegment]) -> list[SymbolHit]:
    hits: list[SymbolHit] = []
    _ = segments
    index = 0
    for span in spans:
        blob = span.text.casefold()
        kind = _match(blob, SUPPORTED_LIGHTING, "lighting")
        if kind is None:
            kind = _match(blob, SUPPORTED_FURNITURE, "furniture")
        if kind is None:
            continue
        hits.append(
            SymbolHit(
                symbol_id=f"sym-{index}",
                kind=kind,
                x_pt=span.x_pt,
                y_pt=span.y_pt,
                evidence=span.text,
            )
        )
        index += 1
    return hits


def _match(blob: str, tokens: frozenset[str], prefix: str) -> str | None:
    for token in tokens:
        if token in blob:
            return f"{prefix}:{token}"
    return None
