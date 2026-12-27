"""Extract embedded PDF images via pypdf (BSD). No remote decode."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from pypdf import PdfReader

from dyar_ai_engine.drawing.pdf_vectors import extract_text_spans


@dataclass
class PageBundle:
    page_index: int
    text: str
    images: list[np.ndarray]


def extract_page_bundles(path: Path) -> list[PageBundle]:
    reader = PdfReader(str(path))
    bundles: list[PageBundle] = []
    for index, page in enumerate(reader.pages):
        spans = extract_text_spans(path, index)
        text = " ".join(span.text for span in spans) or (page.extract_text() or "")
        images: list[np.ndarray] = []
        for item in page.images:
            decoded = _decode_png_bytes(item.data)
            if decoded is not None:
                images.append(decoded)
        bundles.append(PageBundle(page_index=index, text=text, images=images))
    return bundles


def write_view_png(image: np.ndarray, directory: Path, view_id: str) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{view_id}.png"
    cv2.imwrite(str(path), image)
    return path


def _decode_png_bytes(payload: bytes) -> np.ndarray | None:
    if not payload:
        return None
    array = np.frombuffer(payload, dtype=np.uint8)
    decoded = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if decoded is None or decoded.size == 0:
        return None
    return decoded
