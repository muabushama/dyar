"""CPU near-duplicate hashes. No learned embeddings."""

from __future__ import annotations

import cv2
import numpy as np

from dyar_ai_engine.vision.types import RenderView

_SIZE = 8
_NEAR_DUP_BITS = 10
_NEAR_DUP_COLOR = 24.0


def average_hash(image: np.ndarray, size: int = _SIZE) -> int:
    gray = image
    if image.ndim == 3:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(gray, (size, size), interpolation=cv2.INTER_AREA)
    mean = float(small.mean())
    bits = (small >= mean).astype(np.uint8).flatten()
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return value


def hamming_distance(left: int, right: int) -> int:
    return (left ^ right).bit_count()


def color_mood(image: np.ndarray) -> str:
    if image.ndim != 3:
        return "neutral"
    mean_b, mean_g, mean_r = (float(v) for v in image.mean(axis=(0, 1)))
    if mean_r > mean_b + 15 and mean_r > mean_g:
        return "warm"
    if mean_b > mean_r + 15:
        return "cool"
    return "neutral"


def mean_bgr(image: np.ndarray) -> tuple[int, int, int]:
    if image.ndim != 3:
        return (0, 0, 0)
    mean = image.mean(axis=(0, 1))
    return int(mean[0]), int(mean[1]), int(mean[2])


def _color_distance(left: tuple[int, int, int], right: tuple[int, int, int]) -> float:
    return float(
        (left[0] - right[0]) ** 2 + (left[1] - right[1]) ** 2 + (left[2] - right[2]) ** 2
    ) ** 0.5


def mark_duplicates(views: list[RenderView]) -> tuple[list[RenderView], int]:
    """Keep the first view in a near-duplicate cluster; later views point at it."""
    merged = 0
    for index, view in enumerate(views):
        if view.duplicate_of is not None:
            continue
        for other in views[index + 1 :]:
            if other.duplicate_of is not None:
                continue
            if view.room_key != other.room_key:
                continue
            near_hash = hamming_distance(view.ahash, other.ahash) <= _NEAR_DUP_BITS
            near_color = _color_distance(view.mean_bgr, other.mean_bgr) <= _NEAR_DUP_COLOR
            if near_hash or near_color:
                other.duplicate_of = view.view_id
                merged += 1
    return views, merged
