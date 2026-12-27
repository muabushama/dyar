"""Raster fallback (OpenCV). Used only when no PDF vectors exist."""

from __future__ import annotations

import numpy as np

from dyar_ai_engine.drawing.types import VectorSegment


def segments_from_raster(image: np.ndarray) -> list[VectorSegment]:
    """Detect line segments on a bitmap. Does not invent world dimensions."""
    import cv2

    gray = image
    if image.ndim == 3:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 50, 150)
    lines = cv2.HoughLinesP(
        edges,
        rho=1,
        theta=np.pi / 180,
        threshold=20,
        minLineLength=10,
        maxLineGap=4,
    )
    if lines is None:
        return []
    segments: list[VectorSegment] = []
    for row in lines:
        x1, y1, x2, y2 = (int(v) for v in row[0])
        segments.append(
            VectorSegment(
                x1_pt=float(x1),
                y1_pt=float(y1),
                x2_pt=float(x2),
                y2_pt=float(y2),
                source="raster",
            )
        )
    return segments
