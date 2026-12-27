"""Optional local CPU vision adapters. External APIs are forbidden."""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

import numpy as np

from dyar_ai_engine.vision.errors import RemoteVisionForbiddenError, VisionAdapterError
from dyar_ai_engine.vision.types import DesignFeature


class VisionAdapter(Protocol):
    name: str
    local_only: bool

    def infer(self, image: np.ndarray, caption: str) -> list[DesignFeature]: ...


class NullAdapter:
    name = "null"
    local_only = True

    def infer(self, image: np.ndarray, caption: str) -> list[DesignFeature]:
        _ = image, caption
        return []


class RemoteVisionAdapter:
    name = "remote-forbidden"
    local_only = False

    def infer(self, image: np.ndarray, caption: str) -> list[DesignFeature]:
        _ = image, caption
        raise RemoteVisionForbiddenError(
            "external vision APIs are forbidden; company documents must stay local"
        )


def load_local_adapter(artifact_root: Path) -> VisionAdapter:
    """Load a CPU joblib under the artifact root. Missing file → null adapter."""
    path = artifact_root / "vision" / "local_adapter.joblib"
    if not path.is_file():
        return NullAdapter()
    try:
        import joblib
    except ImportError as exc:
        raise VisionAdapterError("joblib is required for a local pretrained adapter") from exc
    loaded = joblib.load(path)
    if getattr(loaded, "local_only", True) is False:
        raise RemoteVisionForbiddenError("adapter marked remote; refused")
    if not callable(getattr(loaded, "infer", None)):
        raise VisionAdapterError("local adapter missing infer()")
    return loaded
