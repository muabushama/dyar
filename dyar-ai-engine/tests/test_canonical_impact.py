"""High-impact canonical review ranks contracted scope and never confirms a candidate."""

from decimal import Decimal

import pandas as pd
from openpyxl import load_workbook

from dyar_ai_engine.canonical.impact import (
    CANDIDATE_SHEET,
    CONFIRMED_SHEET,
    SPEC_SHEETS,
    STATUS_PROVISIONAL,
    contracted_impacts,
    eligible_candidates,
    eligible_specification_differences,
    high_impact_prefix,
    rank_by_contracted_impact,
    review_counts,
    write_impact_workbook,
)
from dyar_ai_engine.canonical.mapping import SourceItem, compare, compare_all
from dyar_ai_engine.estimator.strategy import DEFAULT_PIPELINE
from dyar_ai_engine.etl.taxonomy import catalog_key, classify_family, normalize_description
from dyar_ai_engine.schema.values import Presence


def _item(text: str, unit: str, *projects: str) -> SourceItem:
    folded = normalize_description(text)
    key = catalog_key(classify_family(folded), "", unit, folded)
    return SourceItem(key, folded, unit, frozenset(projects))


def _contracted(rows: list[tuple[str, str, str, str]]) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "anon_id": anon,
                "catalog_key": key,
                "quantity.presence": presence,
                "quantity.value": value,
            }
            for anon, key, presence, value in rows
        ]
    )


def _prices(rows: list[tuple[str, str, str]]) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "anon_id": anon,
                "catalog_key": key,
                "amount.presence": str(Presence.PRESENT),
                "amount.value": value,
            }
            for anon, key, value in rows
        ]
    )


def test_default_strategy_stays_median_and_canonical_stays_opt_in() -> None:
    assert DEFAULT_PIPELINE == "v1sel_median"


def test_billed_quantity_does_not_create_contracted_impact() -> None:
    left = _item("محاره حوائط المدخل", "m2", "anon-p1")
    right = _item("بياض حوائط المدخل", "m2", "anon-p2")
    contracted = _contracted(
        [
            ("anon-p1", left.catalog_key, str(Presence.MISSING), ""),
            ("anon-p2", right.catalog_key, str(Presence.ZERO), "0"),
        ]
    )
    prices = _prices(
        [
            ("anon-p1", left.catalog_key, "40"),
            ("anon-p2", right.catalog_key, "40"),
        ]
    )
    impacts = contracted_impacts([left, right], contracted, prices)
    assert impacts[left.catalog_key].positive_quantity is False
    assert impacts[left.catalog_key].recovered_value is None
    pair = compare(left, right)
    assert pair is not None
    assert eligible_candidates([left, right], [pair], impacts) == []


def test_rank_uses_recovered_contracted_value_and_keeps_candidates_provisional() -> None:
    cheap_left = _item("دهان حوائط المدخل", "m2", "anon-p1")
    cheap_right = _item("طلاء حوائط المدخل", "m2", "anon-p2")
    dear_left = _item("محاره حوائط الصالة", "m2", "anon-p1")
    dear_right = _item("بياض حوائط الصالة", "m2", "anon-p2")
    items = [cheap_left, cheap_right, dear_left, dear_right]
    contracted = _contracted(
        [
            ("anon-p1", cheap_left.catalog_key, str(Presence.PRESENT), "2"),
            ("anon-p2", cheap_right.catalog_key, str(Presence.PRESENT), "2"),
            ("anon-p1", dear_left.catalog_key, str(Presence.PRESENT), "10"),
            ("anon-p2", dear_right.catalog_key, str(Presence.PRESENT), "10"),
        ]
    )
    prices = _prices(
        [
            ("anon-p1", cheap_left.catalog_key, "5"),
            ("anon-p2", cheap_right.catalog_key, "5"),
            ("anon-p1", dear_left.catalog_key, "50"),
            ("anon-p2", dear_right.catalog_key, "50"),
        ]
    )
    pairs = compare_all(items)
    ranked = rank_by_contracted_impact(
        eligible_candidates(items, pairs, contracted_impacts(items, contracted, prices))
    )
    assert ranked[0].recovered_value == Decimal("500")
    assert ranked[0].pair.left in {dear_left.catalog_key, dear_right.catalog_key}
    chosen = high_impact_prefix(ranked, share=Decimal("0.5"))
    assert chosen[0].pair.pair_id == ranked[0].pair.pair_id
    counts = review_counts(pairs, chosen, [])
    assert counts["owner_approved_pairs"] == 0
    assert counts["provisional_candidates"] == counts["candidate_pairs"]
    assert all(row.pair.relation == "candidate_review" for row in chosen)


def test_embedding_only_match_stays_a_provisional_candidate() -> None:
    left = _item("توريد وتركيب باب خشب للمدخل", "pcs", "anon-p1")
    right = _item("باب خشب داخلي مع الحلق", "pcs", "anon-p2")
    pair = compare(left, right, cosine=0.99)
    assert pair is not None
    assert pair.relation == "candidate_review"
    contracted = _contracted(
        [
            ("anon-p1", left.catalog_key, str(Presence.PRESENT), "3"),
            ("anon-p2", right.catalog_key, str(Presence.PRESENT), "3"),
        ]
    )
    prices = _prices(
        [
            ("anon-p1", left.catalog_key, "100"),
            ("anon-p2", right.catalog_key, "100"),
        ]
    )
    ranked = eligible_candidates(
        [left, right], [pair], contracted_impacts([left, right], contracted, prices)
    )
    assert len(ranked) == 1
    assert ranked[0].embedding_only is (pair.reason == "similar_meaning_embedding_only")
    assert pair.relation != "confirmed_equivalent"


def test_specification_differences_stay_off_the_candidate_list(tmp_path) -> None:
    size_left = _item("سيراميك ارضيات 60x60", "m2", "anon-p1")
    size_right = _item("سيراميك ارضيات 60x120", "m2", "anon-p2")
    unit_left = _item("وزرة رخام", "lm", "anon-p1")
    unit_right = _item("وزرة رخام", "m2", "anon-p2")
    room_left = _item("سيراميك حوائط الحمام", "m2", "anon-p1")
    room_right = _item("سيراميك حوائط المطبخ", "m2", "anon-p2")
    material_left = _item("ارضيات رخام الصالة", "m2", "anon-p1")
    material_right = _item("ارضيات جرانيت الصالة", "m2", "anon-p2")
    scope_left = _item("توريد سيراميك ارضيات الصالة", "m2", "anon-p1")
    scope_right = _item("تركيب سيراميك ارضيات الصالة", "m2", "anon-p2")
    same_left = _item("بلاط سيراميك حوائط", "m2", "anon-p1")
    same_right = _item("بلاط سراميك حوائط", "m2", "anon-p2")
    cand_left = _item("دهان حوائط المدخل", "m2", "anon-p1")
    cand_right = _item("طلاء حوائط المدخل", "m2", "anon-p2")
    items = [
        size_left,
        size_right,
        unit_left,
        unit_right,
        room_left,
        room_right,
        material_left,
        material_right,
        scope_left,
        scope_right,
        same_left,
        same_right,
        cand_left,
        cand_right,
    ]
    contracted = _contracted(
        [
            ("anon-p1", item.catalog_key, str(Presence.PRESENT), "4")
            for item in items
            if "anon-p1" in item.projects
        ]
        + [
            ("anon-p2", item.catalog_key, str(Presence.PRESENT), "4")
            for item in items
            if "anon-p2" in item.projects
        ]
    )
    prices = _prices(
        [(anon, item.catalog_key, "20") for item in items for anon in item.projects]
    )
    pairs = compare_all(items)
    impacts = contracted_impacts(items, contracted, prices)
    candidates = rank_by_contracted_impact(eligible_candidates(items, pairs, impacts))
    specs = rank_by_contracted_impact(eligible_specification_differences(items, pairs, impacts))
    confirmed = [pair for pair in pairs if pair.relation == "confirmed_equivalent"]
    assert confirmed
    assert all(row.pair.relation == "candidate_review" for row in candidates)
    assert {row.spec_group for row in specs} >= {"size", "unit", "room", "material", "scope"}
    path = write_impact_workbook(
        tmp_path / "impact.xlsx", items, candidates, specs, confirmed
    )
    book = load_workbook(path)
    sheet = book[CANDIDATE_SHEET]
    assert sheet.sheet_view.rightToLeft
    candidate_rows = range(2, sheet.max_row + 1)
    assert all(sheet.cell(row, 11).value == STATUS_PROVISIONAL for row in candidate_rows)
    assert all(sheet.cell(row, 12).value is None for row in candidate_rows)
    confirmed_ids = {pair.pair_id for pair in confirmed}
    candidate_ids = {
        sheet.cell(row, 14).value for row in candidate_rows if sheet.cell(row, 14).value
    }
    assert candidate_ids.isdisjoint(confirmed_ids)
    spec_ids = set()
    for title in SPEC_SHEETS.values():
        spec = book[title]
        spec_ids.update(
            spec.cell(row, 10).value
            for row in range(2, spec.max_row + 1)
            if spec.cell(row, 10).value
        )
    assert spec_ids.isdisjoint(candidate_ids)
    assert book[CONFIRMED_SHEET].max_row == len(confirmed) + 1
    counts = review_counts(pairs, candidates, specs)
    assert counts["already_confirmed_pairs"] == len(confirmed)
    assert counts["owner_approved_pairs"] == 0
