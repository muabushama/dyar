"""Private overlay images. Write only under DYAR_ARTIFACT_ROOT, never git."""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

from dyar_ai_engine.drawing.types import CanonicalDrawing, RoomGeom


def write_overlay(drawing: CanonicalDrawing, artifact_root: Path) -> Path:
    directory = artifact_root / "drawings" / "overlays"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{drawing.drawing_id}.png"
    canvas = np.zeros((640, 800, 3), dtype=np.uint8)
    canvas[:] = (32, 32, 32)
    for room in drawing.rooms:
        _draw_room(canvas, room)
    cv2.putText(
        canvas,
        "SYNTHETIC overlay — not a real project",
        (20, 30),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.5,
        (200, 200, 200),
        1,
        cv2.LINE_AA,
    )
    cv2.imwrite(str(path), canvas)
    return path


def _draw_room(canvas: np.ndarray, room: RoomGeom) -> None:
    if len(room.polygon_m) < 3:
        return
    xs = [float(pt.x) for pt in room.polygon_m]
    ys = [float(pt.y) for pt in room.polygon_m]
    max_x = max(xs) or 1.0
    max_y = max(ys) or 1.0
    pts = []
    for x, y in zip(xs, ys, strict=True):
        px = int(40 + (x / max_x) * 700)
        py = int(600 - (y / max_y) * 520)
        pts.append([px, py])
    array = np.array(pts, dtype=np.int32).reshape((-1, 1, 2))
    cv2.polylines(canvas, [array], isClosed=True, color=(80, 200, 120), thickness=2)
