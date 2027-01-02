"""Local appearance candidates. No remote API. No fabricated contract scope."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from dyar_ai_engine.vision.adapters import NullAdapter, RemoteVisionAdapter
from dyar_ai_engine.vision.extract_images import extract_page_bundles


class DisabledRemoteAdapter(RemoteVisionAdapter):
    name = "remote-disabled"
    local_only = False
    secret_name = "DYAR_VISION_API_KEY"


def load_mvp_adapter():
    try:
        import cv2  # noqa: F401

        return "local-appearance-v1"
    except Exception:
        return NullAdapter().name


def observe_pdf(path: Path, provider, *, source_document: str) -> list:
    from dyar_ai_engine.mvp.vision_providers import VisionObservation

    try:
        bundles = extract_page_bundles(path)
    except Exception:
        return []
    observations: list[VisionObservation] = []
    for bundle in bundles[:8]:
        for image in bundle.images[:4]:
            obs = provider.analyze_image(image, page_index=bundle.page_index)
            obs.source_document = source_document
            if bundle.text:
                folded = bundle.text.casefold()
                dims = [
                    line.strip()[:80]
                    for line in bundle.text.splitlines()
                    if any(ch.isdigit() for ch in line)
                    and any(unit in line.casefold() for unit in ("m", "متر", "مم", "cm"))
                ]
                obs.written_dimensions = dims[:8]
                if "مطبخ" in folded or "kitchen" in folded:
                    obs.kitchen_cabinetry = True
                    if "kitchen" not in obs.families:
                        obs.families.append("kitchen")
            observations.append(obs)
    return observations


def candidate_families_from_pdf(path: Path) -> list[str]:
    try:
        bundles = extract_page_bundles(path)
    except Exception:
        return []
    families: set[str] = set()
    for bundle in bundles[:8]:
        for image in bundle.images[:4]:
            families.update(_families(image))
    return sorted(families)


def _families(image: np.ndarray) -> list[str]:
    if image is None or image.size == 0:
        return []
    mean = image.reshape(-1, image.shape[-1]).mean(axis=0)
    b, g, r = float(mean[0]), float(mean[1]), float(mean[2])
    found: list[str] = []
    if r > 140 and g > 120 and b < 110:
        found.append("cladding")
    if abs(r - g) < 18 and abs(g - b) < 18 and r > 160:
        found.append("paint")
    if r > 150 and g > 150 and b > 150:
        found.append("ceramic_tile")
    return found
