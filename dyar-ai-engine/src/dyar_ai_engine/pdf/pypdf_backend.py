from __future__ import annotations

from pathlib import Path

from pypdf import PdfReader

from dyar_ai_engine.pdf.base import PdfPage


class PypdfBackend:
    name = "pypdf"

    def page_count(self, path: Path) -> int:
        return len(PdfReader(str(path)).pages)

    def extract_pages(self, path: Path) -> list[PdfPage]:
        reader = PdfReader(str(path))
        pages: list[PdfPage] = []
        for index, page in enumerate(reader.pages):
            pages.append(PdfPage(index=index, text=page.extract_text() or ""))
        return pages
