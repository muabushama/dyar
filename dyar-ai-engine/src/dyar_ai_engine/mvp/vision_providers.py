"""Provider-independent vision. Remote adapters stay disabled until authorized."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Protocol

from dyar_ai_engine.vision.errors import RemoteVisionForbiddenError


@dataclass
class VisionObservation:
    room_type: str | None = None
    floor_finish: str | None = None
    wall_finish: str | None = None
    ceiling_features: list[str] = field(default_factory=list)
    moldings: bool | None = None
    gypsum_board: bool | None = None
    lighting_types: list[str] = field(default_factory=list)
    wood_elements: bool | None = None
    bathroom_fixtures: list[str] = field(default_factory=list)
    furniture: list[str] = field(default_factory=list)
    families: list[str] = field(default_factory=list)
    page_index: int | None = None
    evidence: list[str] = field(default_factory=list)
    uncertainty: str = "high"
    review: bool = True
    provider: str = "none"
    source_document: str | None = None
    wall_panels: bool | None = None
    kitchen_cabinetry: bool | None = None
    doors_windows: list[str] = field(default_factory=list)
    written_dimensions: list[str] = field(default_factory=list)
    visible_material_specs: list[str] = field(default_factory=list)


class VisionProvider(Protocol):
    name: str
    local_only: bool
    enabled: bool
    model_id: str

    def analyze_image(self, image, *, page_index: int) -> VisionObservation: ...


class LocalHeuristicProvider:
    name = "local-heuristic"
    local_only = True
    enabled = True
    model_id = "opencv-mean-bgr-v1"

    def analyze_image(self, image, *, page_index: int) -> VisionObservation:
        from dyar_ai_engine.mvp.vision_local import _families

        families = _families(image)
        floor = "ceramic_tile" if "ceramic_tile" in families else None
        wall = "paint" if "paint" in families else ("cladding" if "cladding" in families else None)
        return VisionObservation(
            families=families,
            page_index=page_index,
            evidence=["local-heuristic-colour"],
            uncertainty="high",
            review=True,
            provider=self.name,
            floor_finish=floor,
            wall_finish=wall,
            gypsum_board="gypsum_ceiling" in families or "gypsum_board" in families,
            wood_elements="cladding" in families,
            wall_panels="cladding" in families,
        )


class DisabledGeminiProvider:
    name = "gemini"
    local_only = False
    enabled = False
    model_id = os.environ.get("DYAR_GEMINI_VISION_MODEL", "gemini-3.5-flash-lite")
    secret_name = "DYAR_GEMINI_API_KEY"

    def analyze_image(self, image, *, page_index: int) -> VisionObservation:
        from dyar_ai_engine.mvp.vision_gemini import PreparedGeminiProvider

        return PreparedGeminiProvider().analyze_image(image, page_index=page_index)


class DisabledOpenAIProvider:
    name = "openai-vision"
    local_only = False
    enabled = False
    model_id = os.environ.get("DYAR_OPENAI_VISION_MODEL", "gpt-4o-mini")
    secret_name = "DYAR_OPENAI_API_KEY"

    def analyze_image(self, image, *, page_index: int) -> VisionObservation:
        raise RemoteVisionForbiddenError(
            "OpenAI vision disabled until owner sets and authorizes DYAR_OPENAI_API_KEY"
        )


def load_vision_provider() -> VisionProvider:
    requested = os.environ.get("DYAR_VISION_PROVIDER", "local").strip().casefold()
    if requested in {"gemini", "google"}:
        return DisabledGeminiProvider()
    if requested in {"openai", "openai-vision"}:
        return DisabledOpenAIProvider()
    return LocalHeuristicProvider()


def inspect_local_hardware() -> dict[str, object]:
    info: dict[str, object] = {"cpu_count": os.cpu_count(), "cuda": False, "vram_mb": None}
    try:
        import torch

        info["cuda"] = bool(torch.cuda.is_available())
        if info["cuda"]:
            info["vram_mb"] = int(torch.cuda.get_device_properties(0).total_memory / 1024 / 1024)
    except Exception:
        pass
    return info
