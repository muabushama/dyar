"""Future DXF/IFC adapters. Interfaces only — no commercial 3D runtime."""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

from dyar_ai_engine.drawing.errors import DrawingAdapterError
from dyar_ai_engine.drawing.types import CanonicalDrawing


class DrawingFormatAdapter(Protocol):
    name: str

    def load(self, path: Path) -> CanonicalDrawing: ...


class DxfAdapter:
    name = "dxf"

    def load(self, path: Path) -> CanonicalDrawing:
        raise DrawingAdapterError(
            f"DXF adapter is an interface only; not implemented for {path.name}"
        )


class IfcAdapter:
    name = "ifc"

    def load(self, path: Path) -> CanonicalDrawing:
        raise DrawingAdapterError(
            f"IFC adapter is an interface only; not implemented for {path.name}"
        )
