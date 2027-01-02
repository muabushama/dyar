"""Arabic construction terminology expands matching text. Ambiguous pairs stay unmatched."""

from dyar_ai_engine.canonical.matcher_review import score_pair_texts
from dyar_ai_engine.external.semantic_match import expand_terminology, specification_blocks


def test_paint_synonyms_expand() -> None:
    expanded = expand_terminology("دهان حوائط بلاستيك")
    assert "طلا" in expanded
    assert "بويه" in expanded


def test_specification_blocks_keep_bathroom_and_kitchen_distinct() -> None:
    assert specification_blocks("سيراميك حمام", "m2", "سيراميك مطبخ", "m2") == "different_room"


def test_ambiguous_pair_is_not_auto_approved() -> None:
    scored = score_pair_texts("دهان حوائط", "بويه حوائط", unit_a="m2", unit_b="m2")
    assert scored["auto_approved"] is False
    assert scored["decision"] != "matched" or scored["blocked"] is None
