"""Replaceable PDF backend. Default is pypdf; PyMuPDF is license-gated."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from dyar_ai_engine.config import Settings, load_settings


class PdfBackendError(RuntimeError):
    """PDF backend cannot be used."""


@dataclass(frozen=True)
class PdfPage:
    index: int
    text: str


class PdfBackend(Protocol):
    name: str

    def page_count(self, path: Path) -> int: ...

    def extract_pages(self, path: Path) -> list[PdfPage]: ...


def load_pdf_backend(settings: Settings | None = None) -> PdfBackend:
    cfg = settings or load_settings()
    name = cfg.pdf_backend.lower()
    if name == "pypdf":
        from dyar_ai_engine.pdf.pypdf_backend import PypdfBackend

        return PypdfBackend()
    if name in {"pymupdf", "fitz"}:
        if not cfg.accept_pymupdf_agpl:
            raise PdfBackendError(
                "PyMuPDF is AGPL-3.0 and is disabled by default. Set "
                "DYAR_ACCEPT_PYMUPDF_AGPL=1 only after an explicit license "
                "decision, and install optional extra [pdf-pymupdf]."
            )
        from dyar_ai_engine.pdf.pymupdf_backend import PyMuPdfBackend

        return PyMuPdfBackend()
    raise PdfBackendError(f"Unknown PDF backend {name!r}. Use pypdf or pymupdf.")
