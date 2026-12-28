import zipfile
from decimal import Decimal
from pathlib import Path

import pytest
from openpyxl import Workbook

from dyar_ai_engine.drawing.dimensions import parse_printed_scale
from dyar_ai_engine.drawing.types import TextSpan
from dyar_ai_engine.etl.archives import ArchiveSafetyError, safe_extract_zip
from dyar_ai_engine.etl.layout import classify_row, detect_layout
from dyar_ai_engine.etl.taxonomy import catalog_key, normalize_description
from dyar_ai_engine.etl.textnorm import normalize_header
from dyar_ai_engine.schema.values import Presence, parse_observed
from dyar_ai_engine.vision.features import features_from_views
from dyar_ai_engine.vision.types import RenderView


def test_kashida_header_is_folded() -> None:
    assert normalize_header("بيـــــــــــان الاعــمـــال") == "بيان الاعمال"


def test_layout_does_not_treat_total_column_as_description() -> None:
    book = Workbook()
    sheet = book.active
    sheet["A6"] = "م"
    sheet["B6"] = "بيـــــــــــان الاعــمـــال"
    sheet["C6"] = "الوحدة"
    sheet["D6"] = "كميه التعاقد"
    sheet["E6"] = "حالي"
    sheet["F6"] = "الفئة"
    sheet["G6"] = "الاجمالي التكاليف للبند بالجنيه"
    sheet["H6"] = "تكلفه خامه -"
    sheet["I6"] = "تكلفه مصنعيه و عماله"
    sheet["B8"] = "سيراميك أرضيات 60x60"
    sheet["C8"] = "م2"
    sheet["D8"] = 20
    sheet["E8"] = 5
    sheet["F8"] = 100
    layout = detect_layout(sheet)
    assert layout.description_col() == 2
    assert layout.contracted_col() == 4
    assert layout.executed_col() == 5
    assert layout.rate_col() == 6
    assert layout.col("line_total") == 7
    assert layout.col("material_cost") == 8
    assert layout.col("labor_cost") == 9


def test_section_and_subtotal_rows_are_not_items() -> None:
    assert classify_row(description="أعمال الأرضيات", unit="", has_quantity=False) == "section"
    assert classify_row(description="اجمالي القسم", unit="", has_quantity=False) == "subtotal"
    assert classify_row(description="سيراميك", unit="م2", has_quantity=True) == "item"


def test_catalog_keeps_distinct_other_items() -> None:
    first = catalog_key("other", "", "m2", normalize_description("دهان حوائط داخلية"))
    second = catalog_key("other", "", "m2", normalize_description("دهان أسقف"))
    assert first != second
    assert first.startswith("other|")


def test_zip_path_traversal_rejected(tmp_path: Path) -> None:
    archive = tmp_path / "bad.zip"
    with zipfile.ZipFile(archive, "w") as handle:
        handle.writestr("../escape.txt", "nope")
    with pytest.raises(ArchiveSafetyError):
        safe_extract_zip(archive, tmp_path / "out")


def test_zip_extracts_jpeg_member(tmp_path: Path) -> None:
    archive = tmp_path / "ok.zip"
    with zipfile.ZipFile(archive, "w") as handle:
        handle.writestr("photos/room.jpeg", b"fake-jpeg")
    members = safe_extract_zip(archive, tmp_path / "out")
    kept = [item for item in members if item.skipped is None]
    assert len(kept) == 1
    assert kept[0].dest.is_file()


def test_printed_scale_patterns() -> None:
    spans = [TextSpan(text="SCALE 1:50", x_pt=10, y_pt=10, size_pt=8)]
    assert parse_printed_scale(spans) == Decimal("50")
    spans = [TextSpan(text="1 / 40", x_pt=10, y_pt=10, size_pt=8)]
    assert parse_printed_scale(spans) == Decimal("40")


def test_arabic_caption_features_do_not_need_ascii_boundaries() -> None:
    view = RenderView(
        view_id="view-0",
        page_index=0,
        room_key="living",
        section="perspective",
        ahash=0,
        mean_bgr=(10, 10, 10),
        caption_text="سقف جبس بورد مع إنارة",
        color_mood="neutral",
        evidence=["caption"],
    )
    features = features_from_views([view], source_uri="file://synthetic.pdf")
    families = {item.family for item in features}
    assert "gypsum_board" in families or "ceiling_design" in families


def test_float_still_rejected_at_parse_boundary() -> None:
    with pytest.raises(ValueError, match="IEEE-754"):
        parse_observed(1.5)
    assert parse_observed(3).presence is Presence.PRESENT


def test_stored_excel_numeric_cells_use_decimal_not_ieee() -> None:
    from dyar_ai_engine.etl.extract import _cell_observed

    book = Workbook()
    sheet = book.active
    sheet["A1"] = 12.5
    sheet["B1"] = "=A1*2"
    observed = _cell_observed(sheet, 1, 1)
    assert observed.presence is Presence.PRESENT
    assert observed.value == Decimal("12.5")
    formula = _cell_observed(sheet, 2, 1)
    assert formula.presence is Presence.UNKNOWN


def test_independent_certificate_total_uses_qty_times_rate() -> None:
    from dyar_ai_engine.audit.identity import ProjectFile, ProjectRecord
    from dyar_ai_engine.audit.roles import FileRole
    from dyar_ai_engine.etl.extract import _extract_certificate
    from dyar_ai_engine.etl.tables import CanonicalBundle

    book = Workbook()
    sheet = book.active
    sheet.title = "cert"
    sheet["A6"] = "بيان الأعمال"
    sheet["B6"] = "الوحدة"
    sheet["C6"] = "كميه التعاقد"
    sheet["D6"] = "حالي"
    sheet["E6"] = "الفئة"
    sheet["A8"] = "سيراميك أرضيات"
    sheet["B8"] = "م2"
    sheet["C8"] = 10
    sheet["D8"] = 2.5
    sheet["E8"] = 40
    sheet["F8"] = 9999
    record = ProjectRecord(
        anon_id="anon-dev",
        relative_path="p",
        files=[
            ProjectFile(
                relative_path="p.xlsx",
                path=Path("p.xlsx"),
                role=FileRole.XLSX_CERTIFICATE,
                mime_type="xlsx",
                size=1,
                sha256="ab" * 32,
            )
        ],
    )
    bundle = CanonicalBundle()
    _extract_certificate(
        bundle,
        record,
        record.files[0],
        "doc-1",
        sheet,
        "development",
        {},
        {},
    )
    assert len(bundle.payment_certificates) == 1
    total = bundle.payment_certificates[0].total
    assert total.presence is Presence.PRESENT
    assert total.value == Decimal("100.0") or total.value == Decimal("100")
