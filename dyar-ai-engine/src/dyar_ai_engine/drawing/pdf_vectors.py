"""Vector PDF extraction via pypdf (BSD). Prefer this over raster."""

from __future__ import annotations

from pathlib import Path

from pypdf import PdfReader
from pypdf.generic import ContentStream

from dyar_ai_engine.drawing.types import TextSpan, VectorSegment


def page_size_pt(path: Path, page_index: int) -> tuple[float, float]:
    page = PdfReader(str(path)).pages[page_index]
    box = page.mediabox
    return float(box.width), float(box.height)


def extract_text_spans(path: Path, page_index: int) -> list[TextSpan]:
    page = PdfReader(str(path)).pages[page_index]
    spans: list[TextSpan] = []

    def visitor(text: str, _cm: object, tm: object, _font: object, font_size: object) -> None:
        raw = (text or "").strip()
        if not raw:
            return
        matrix = list(tm) if tm is not None else [1, 0, 0, 1, 0, 0]
        x_pt = float(matrix[4]) if len(matrix) > 4 else 0.0
        y_pt = float(matrix[5]) if len(matrix) > 5 else 0.0
        size = None
        try:
            size = float(font_size) if font_size is not None else None
        except (TypeError, ValueError):
            size = None
        spans.append(TextSpan(text=raw, x_pt=x_pt, y_pt=y_pt, size_pt=size))

    page.extract_text(visitor_text=visitor)
    return spans


def extract_segments(path: Path, page_index: int) -> list[VectorSegment]:
    reader = PdfReader(str(path))
    page = reader.pages[page_index]
    contents = page.get_contents()
    if contents is None:
        return []
    stream = ContentStream(contents, reader)
    segments: list[VectorSegment] = []
    cx = cy = 0.0
    start_x = start_y = 0.0
    path: list[tuple[float, float]] = []

    def flush_open() -> None:
        nonlocal path
        for index in range(len(path) - 1):
            x1, y1 = path[index]
            x2, y2 = path[index + 1]
            if x1 == x2 and y1 == y2:
                continue
            segments.append(
                VectorSegment(x1_pt=x1, y1_pt=y1, x2_pt=x2, y2_pt=y2, source="vector")
            )
        path = []

    for operands, operator in stream.operations:
        op = operator.decode("latin-1") if isinstance(operator, bytes) else str(operator)
        nums = [_to_float(item) for item in operands]
        if op == "m" and len(nums) >= 2:
            cx, cy = nums[0], nums[1]
            start_x, start_y = cx, cy
            path = [(cx, cy)]
        elif op == "l" and len(nums) >= 2:
            nx, ny = nums[0], nums[1]
            path.append((nx, ny))
            cx, cy = nx, ny
        elif op == "h":
            path.append((start_x, start_y))
        elif op == "re" and len(nums) >= 4:
            x, y, width, height = nums[0], nums[1], nums[2], nums[3]
            rect = [
                (x, y),
                (x + width, y),
                (x + width, y + height),
                (x, y + height),
                (x, y),
            ]
            for index in range(len(rect) - 1):
                a, b = rect[index], rect[index + 1]
                segments.append(
                    VectorSegment(
                        x1_pt=a[0],
                        y1_pt=a[1],
                        x2_pt=b[0],
                        y2_pt=b[1],
                        source="vector",
                    )
                )
        elif op in {"S", "s", "B", "b", "f", "F", "B*", "b*"}:
            if op in {"s", "b", "b*"}:
                path.append((start_x, start_y))
            flush_open()
        elif op == "n":
            path = []
    return segments


def _to_float(value: object) -> float:
    try:
        return float(value)  # PDF user-space points, not a commercial quantity
    except (TypeError, ValueError):
        return 0.0
