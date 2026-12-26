from pathlib import Path

import pytest

from dyar_ai_engine.config import Settings
from dyar_ai_engine.fixtures import write_synthetic_pdf
from dyar_ai_engine.pdf import PdfBackendError, load_pdf_backend


def test_default_backend_is_pypdf(tmp_path: Path) -> None:
    pdf = write_synthetic_pdf(tmp_path / "synthetic-note.pdf")
    backend = load_pdf_backend(Settings())
    assert backend.name == "pypdf"
    assert backend.page_count(pdf) == 1
    pages = backend.extract_pages(pdf)
    assert len(pages) == 1


def test_pymupdf_requires_license_gate() -> None:
    with pytest.raises(PdfBackendError, match="AGPL"):
        load_pdf_backend(Settings(pdf_backend="pymupdf", accept_pymupdf_agpl=False))


def test_pymupdf_without_extra_still_errors() -> None:
    with pytest.raises(PdfBackendError):
        load_pdf_backend(Settings(pdf_backend="pymupdf", accept_pymupdf_agpl=True))
