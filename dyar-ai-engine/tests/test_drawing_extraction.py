import json
from decimal import Decimal
from importlib import resources
from pathlib import Path

import numpy as np
import pytest

from dyar_ai_engine.drawing.adapters import DxfAdapter, IfcAdapter
from dyar_ai_engine.drawing.correct import ManualCorrection, apply_corrections
from dyar_ai_engine.drawing.engine import extract_drawing, extract_synthetic_drawings
from dyar_ai_engine.drawing.errors import DrawingAdapterError
from dyar_ai_engine.drawing.evaluate import GoldenQuantities, evaluate
from dyar_ai_engine.drawing.raster import segments_from_raster
from dyar_ai_engine.drawing.synthetic import write_conflict_drawing_pdf, write_synthetic_drawing_pdf
from dyar_ai_engine.pdf import load_pdf_backend


def test_default_pdf_backend_is_pypdf() -> None:
    assert load_pdf_backend().name == "pypdf"


def test_synthetic_floor_and_ceiling_quantities(tmp_path: Path) -> None:
    run = extract_synthetic_drawings(tmp_path / "artifacts", tmp_path / "data")
    drawing = run.drawing
    assert drawing.extraction_mode == "vector"
    assert drawing.pdf_backend == "pypdf"
    assert 0 in drawing.page_classes
    assert drawing.page_classes[0] == "floor_plan"
    assert drawing.page_classes[1] == "ceiling_plan"
    living = [room for room in drawing.rooms if room.space_key == "living"]
    assert living
    floors = [room.floor_area_m2 for room in living if room.floor_area_m2 is not None]
    ceilings = [room.ceiling_area_m2 for room in living if room.ceiling_area_m2 is not None]
    assert floors == [Decimal("20.00")]
    assert ceilings == [Decimal("20.00")]
    raw = resources.files("dyar_ai_engine.drawing.goldens").joinpath("engineer_reviewed.json")
    golden = GoldenQuantities.model_validate(json.loads(raw.read_text(encoding="utf-8")))
    assert evaluate(drawing, golden) == []
    overlay = Path(drawing.overlay_path or "")
    assert overlay.is_file()
    assert "artifacts" in overlay.parts or "drawings" in overlay.parts
    assert any(sym.kind.startswith("lighting:") for sym in drawing.symbols)
    assert any(sym.kind.startswith("furniture:") for sym in drawing.symbols)


def test_conflicting_scales_block_measured_area(tmp_path: Path) -> None:
    pdf = write_conflict_drawing_pdf(tmp_path / "conflict.pdf")
    drawing = extract_drawing(
        pdf,
        drawing_id="SYN-DWG-CONFLICT",
        artifact_root=tmp_path / "artifacts",
        review_status="engine_synthetic",
    )
    assert drawing.conflicts
    assert drawing.verified is False
    assert all(room.floor_area_m2 is None for room in drawing.rooms)


def test_no_invented_opening_or_wall_net_area(tmp_path: Path) -> None:
    run = extract_synthetic_drawings(tmp_path / "artifacts", tmp_path / "data")
    opening = next(item for item in run.drawing.quantities if item.name == "opening_area_total")
    assert opening.value is None
    door = next(item for item in run.drawing.quantities if item.name == "door_width")
    assert door.value == Decimal("1.00")
    window = next(item for item in run.drawing.quantities if item.name == "window_width")
    assert window.value == Decimal("1.20")
    wall_area = next(item for item in run.drawing.quantities if item.name == "wall_area_gross")
    assert wall_area.value == Decimal("54.00")


def test_dxf_ifc_are_interfaces_only(tmp_path: Path) -> None:
    dummy = tmp_path / "x.dxf"
    dummy.write_text("SYNTHETIC", encoding="utf-8")
    with pytest.raises(DrawingAdapterError, match="interface only"):
        DxfAdapter().load(dummy)
    with pytest.raises(DrawingAdapterError, match="interface only"):
        IfcAdapter().load(tmp_path / "x.ifc")


def test_manual_correction_requires_source(tmp_path: Path) -> None:
    run = extract_synthetic_drawings(tmp_path / "artifacts", tmp_path / "data")
    with pytest.raises(ValueError, match="source_uri"):
        apply_corrections(run.drawing, ManualCorrection(source_uri="  "))
    updated = apply_corrections(
        run.drawing,
        ManualCorrection(source_uri="synthetic://engineer-note", notes="keep scale"),
    )
    assert "keep scale" in updated.notes


def test_raster_fallback_does_not_invent_metres() -> None:
    image = np.zeros((80, 80), dtype=np.uint8)
    image[10:70, 10] = 255
    image[10:70, 70] = 255
    image[10, 10:70] = 255
    image[70, 10:70] = 255
    segments = segments_from_raster(image)
    assert segments
    assert all(item.source == "raster" for item in segments)


def test_vector_preferred_on_synthetic_pdf(tmp_path: Path) -> None:
    pdf = write_synthetic_drawing_pdf(tmp_path / "plan.pdf")
    drawing = extract_drawing(
        pdf,
        drawing_id="SYN-DWG-VEC",
        artifact_root=tmp_path / "art",
        review_status="engine_synthetic",
        write_overlay_image=False,
    )
    assert drawing.extraction_mode == "vector"
    assert drawing.overlay_path is None
