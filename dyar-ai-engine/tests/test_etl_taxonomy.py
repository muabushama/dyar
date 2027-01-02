from dyar_ai_engine.audit.roles import FileRole, classify_role
from dyar_ai_engine.etl.taxonomy import (
    catalog_key,
    classify_family,
    extract_spec,
    normalize_description,
    normalize_unit,
)


def test_arabic_english_units_and_families() -> None:
    assert normalize_unit("م2") == "m2"
    assert normalize_unit("متر مربع") == "m2"
    assert normalize_unit("lm") == "lm"
    assert normalize_unit("م ط") == "lm"
    assert normalize_unit("م.ط") == "lm"
    assert normalize_unit("مط") == "lm"
    assert classify_family("SYNTHETIC ceramic floor tile 60x60") == "ceramic_tile"
    assert classify_family("سيراميك أرضيات 30x30") == "ceramic_tile"
    assert classify_family("porcelain tile 60x60") == "porcelain_tile"
    assert classify_family("دهان بلاستيك") == "paint_plastic"
    assert classify_family("بورسليين هندي 60x120") == "porcelain_tile"
    assert classify_family("كابل 2*16 مم") == "electrical"
    assert classify_family("بانيو ديورافيت") == "sanitary"


def test_different_specs_are_not_merged() -> None:
    ceramic_60 = catalog_key("ceramic_tile", extract_spec("tile 60x60"), "m2")
    ceramic_30 = catalog_key("ceramic_tile", extract_spec("سيراميك 30x30"), "m2")
    porcelain_60 = catalog_key("porcelain_tile", extract_spec("porcelain 60x60"), "m2")
    assert ceramic_60 != ceramic_30
    assert ceramic_60 != porcelain_60
    assert "60x60" in ceramic_60
    assert "30x30" in ceramic_30


def test_room_schedule_is_not_boq_or_certificate() -> None:
    assert classify_role("SYNTH-Alpha/room-schedule.xlsx") is FileRole.SCHEDULE
    assert classify_role("SYNTH-Alpha/original-boq.xlsx") is FileRole.BOQ
    assert classify_role("SYNTH-Alpha/final-certificate.xlsx") is FileRole.XLSX_CERTIFICATE
    assert classify_role("مشروع/مستخلص ختامي.xlsx") is FileRole.XLSX_CERTIFICATE
    assert classify_role("مشروع/INTERIOR DESIGN.pdf") is FileRole.PDF_3D
    assert classify_role("مشروع/FINAL 2D.pdf") is FileRole.PDF_2D
    assert classify_role("مشروع/عقد التنفيذ.pdf") is FileRole.OTHER


def test_description_normalize_preserves_arabic() -> None:
    text = normalize_description("  سيراميك   أرضيات  ")
    assert "سيراميك" in text
    assert "  " not in text
