"""Optional AGPL PyMuPDF backend. Not imported unless license gate is open."""

from __future__ import annotations

from pathlib import Path

from dyar_ai_engine.pdf.base import PdfBackendError, PdfPage


class PyMuPdfBackend:
    name = "pymupdf"

    def __init__(self) -> None:
        try:
            import fitz  # type: ignore[import-untyped]
        except ImportError as exc:
            raise PdfBackendError(
                "pymupdf is not installed. Install optional extra [pdf-pymupdf] "
                "only after an explicit AGPL license decision."
            ) from exc
        self._fitz = fitz

    def page_count(self, path: Path) -> int:
        with self._fitz.open(path) as document:
            return document.page_count

    def extract_pages(self, path: Path) -> list[PdfPage]:
        pages: list[PdfPage] = []
        with self._fitz.open(path) as document:
            for index, page in enumerate(document):
                pages.append(PdfPage(index=index, text=page.get_text() or ""))
        return pages
