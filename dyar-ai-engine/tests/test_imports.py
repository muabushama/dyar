"""Smoke-import CPU stack. Does not train models or load real data."""

from __future__ import annotations

import numpy as np
import pandas as pd
from openpyxl import Workbook
from shapely.geometry import Polygon


def test_core_scientific_imports() -> None:
    import catboost
    import cv2
    import fastapi
    import joblib
    import sklearn
    import streamlit

    assert np.__version__
    assert pd.__version__
    assert sklearn.__version__
    assert catboost.__version__
    assert cv2.__version__
    assert joblib.__version__
    assert fastapi.__version__
    assert streamlit.__version__


def test_openpyxl_roundtrip(tmp_path) -> None:
    path = tmp_path / "synthetic.xlsx"
    book = Workbook()
    sheet = book.active
    assert sheet is not None
    sheet["A1"] = "SYNTHETIC"
    book.save(path)
    assert path.is_file()


def test_opencv_synthetic_image() -> None:
    import cv2

    image = np.zeros((16, 16, 3), dtype=np.uint8)
    assert image.shape == (16, 16, 3)
    ok, encoded = cv2.imencode(".png", image)
    assert ok
    assert encoded.size > 0


def test_shapely_synthetic_room_area() -> None:
    from dyar_ai_engine.geometry import polygon_area_m2, synthetic_room_polygon

    polygon = synthetic_room_polygon()
    assert isinstance(polygon, Polygon)
    assert polygon_area_m2(polygon) == 20
