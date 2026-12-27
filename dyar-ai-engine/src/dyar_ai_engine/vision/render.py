"""Replaceable page rendering. Default is embedded-image composite, not AGPL."""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

import cv2
import numpy as np

from dyar_ai_engine.config import load_settings
from dyar_ai_engine.vision.errors import VisionAdapterError


class PageRenderer(Protocol):
    name: str

    def rasterize(self, path: Path, page_index: int) -> np.ndarray | None: ...


class EmbeddedImageRenderer:
    """Default: not a PDF rasterizer. Engine composites extracted XObjects."""

    name = "embedded_images"

    def rasterize(self, path: Path, page_index: int) -> np.ndarray | None:
        _ = path, page_index
        return None


class PdfiumRenderer:
    name = "pdfium"

    def rasterize(self, path: Path, page_index: int) -> np.ndarray | None:
        try:
            import pypdfium2 as pdfium
        except ImportError as exc:
            raise VisionAdapterError(
                "pypdfium2 is not installed. Optional extra [pdf-pdfium] is Apache/BSD."
            ) from exc
        document = pdfium.PdfDocument(str(path))
        try:
            page = document[page_index]
            bitmap = page.render(scale=1.0)
            pil = bitmap.to_pil()
            array = np.array(pil.convert("RGB"))
            return cv2.cvtColor(array, cv2.COLOR_RGB2BGR)
        finally:
            document.close()


class PyMuPdfPageRenderer:
    name = "pymupdf"

    def rasterize(self, path: Path, page_index: int) -> np.ndarray | None:
        settings = load_settings()
        if not settings.accept_pymupdf_agpl:
            raise VisionAdapterError(
                "PyMuPDF page raster is AGPL-3.0 and disabled by default. "
                "Set DYAR_ACCEPT_PYMUPDF_AGPL=1 only after a license decision."
            )
        try:
            import fitz
        except ImportError as exc:
            raise VisionAdapterError("pymupdf is not installed.") from exc
        with fitz.open(path) as document:
            page = document.load_page(page_index)
            pix = page.get_pixmap()
            array = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.h, pix.w, pix.n)
            if pix.n == 4:
                return cv2.cvtColor(array, cv2.COLOR_RGBA2BGR)
            if pix.n == 3:
                return cv2.cvtColor(array, cv2.COLOR_RGB2BGR)
            return array


def load_page_renderer() -> PageRenderer:
    settings = load_settings()
    name = settings.pdf_backend.lower()
    if name in {"pymupdf", "fitz"}:
        return PyMuPdfPageRenderer()
    if name == "pdfium":
        return PdfiumRenderer()
    return EmbeddedImageRenderer()


def composite_page(images: list[np.ndarray]) -> np.ndarray:
    canvas = np.zeros((360, 640, 3), dtype=np.uint8)
    canvas[:] = (28, 28, 28)
    if not images:
        return canvas
    width = 640 // min(len(images), 3)
    for index, image in enumerate(images[:3]):
        resized = cv2.resize(image, (width - 8, 300))
        x0 = index * width + 4
        canvas[30 : 30 + resized.shape[0], x0 : x0 + resized.shape[1]] = resized
    return canvas
