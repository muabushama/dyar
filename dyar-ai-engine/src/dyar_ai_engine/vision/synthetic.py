"""SYNTHETIC 3D-render PDF with embedded images. Not a real DYAR project."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, NumberObject

MARKER = "SYNTHETIC"


def write_synthetic_render_pdf(path: Path) -> Path:
    writer = PdfWriter()
    living = _swatch((40, 90, 160), noise=0)
    living_dup = living.copy()
    living_dup[0, 0] = (41, 91, 161)
    bath = _swatch((140, 120, 70), noise=0)
    kitchen = _swatch((180, 200, 210), noise=0)
    _add_page(
        writer,
        living,
        "SYNTHETIC LIVING ROOM PERSPECTIVE RENDER "
        "OAK FLOOR GYPSUM BOARD CEILING DOWNLIGHT DECORATIVE PANEL "
        "WALL MOLDING SOFA DOOR TV UNIT",
    )
    _add_page(
        writer,
        living_dup,
        "SYNTHETIC LIVING ROOM PERSPECTIVE RENDER OAK FLOOR DOWNLIGHT",
    )
    _add_page(
        writer,
        bath,
        "SYNTHETIC BATHROOM PERSPECTIVE RENDER MARBLE WALL ACME MIRROR "
        "WASHBASIN WATERPROOFING MEMBRANE TILE 600x600",
    )
    _add_page(
        writer,
        kitchen,
        "SYNTHETIC KITCHEN PERSPECTIVE RENDER KITCHEN CABINET GLASS PARTITION",
    )
    writer.add_metadata({"/Title": "SYNTHETIC DYAR design render — not production data"})
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        writer.write(handle)
    return path


def _swatch(bgr: tuple[int, int, int], *, noise: int) -> np.ndarray:
    image = np.zeros((48, 64, 3), dtype=np.uint8)
    image[:, :] = bgr
    if noise:
        rng = np.random.default_rng(4)
        jitter = rng.integers(-noise, noise + 1, size=image.shape, dtype=np.int16)
        image = np.clip(image.astype(np.int16) + jitter, 0, 255).astype(np.uint8)
    return image


def _add_page(writer: PdfWriter, image: np.ndarray, caption: str) -> None:
    page = writer.add_blank_page(width=595, height=842)
    rgb = image[:, :, ::-1].tobytes()
    height, width = image.shape[:2]
    xobject = DecodedStreamObject()
    xobject.set_data(rgb)
    xobject[NameObject("/Type")] = NameObject("/XObject")
    xobject[NameObject("/Subtype")] = NameObject("/Image")
    xobject[NameObject("/Width")] = NumberObject(width)
    xobject[NameObject("/Height")] = NumberObject(height)
    xobject[NameObject("/ColorSpace")] = NameObject("/DeviceRGB")
    xobject[NameObject("/BitsPerComponent")] = NumberObject(8)
    ref = writer._add_object(xobject)
    xobjects = DictionaryObject()
    xobjects[NameObject("/Im1")] = ref
    font = DictionaryObject()
    font[NameObject("/Type")] = NameObject("/Font")
    font[NameObject("/Subtype")] = NameObject("/Type1")
    font[NameObject("/BaseFont")] = NameObject("/Helvetica")
    fonts = DictionaryObject()
    fonts[NameObject("/F1")] = font
    resources = DictionaryObject()
    resources[NameObject("/XObject")] = xobjects
    resources[NameObject("/Font")] = fonts
    page[NameObject("/Resources")] = resources
    content = DecodedStreamObject()
    # Caption is ASCII (SYNTHETIC fixture). Split for PDF text showing.
    lines = _caption_lines(caption)
    chunks = ["q 320 0 0 240 80 400 cm /Im1 Do Q"]
    y_pt = 360
    for line in lines:
        chunks.append(f"BT /F1 10 Tf 80 {y_pt} Td ({line}) Tj ET")
        y_pt -= 14
    content.set_data("\n".join(chunks).encode("latin-1"))
    page[NameObject("/Contents")] = content


def _caption_lines(caption: str) -> list[str]:
    words = caption.split()
    lines: list[str] = []
    current: list[str] = []
    for word in words:
        trial = " ".join([*current, word])
        if len(trial) > 48 and current:
            lines.append(" ".join(current))
            current = [word]
        else:
            current.append(word)
    if current:
        lines.append(" ".join(current))
    return lines
