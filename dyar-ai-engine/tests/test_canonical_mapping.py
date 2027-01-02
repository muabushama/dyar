"""Canonical BOQ identities on invented items: strict merges, no leakage, default unchanged."""

import json
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from openpyxl import load_workbook

from dyar_ai_engine.audit.identity import anonymous_project_id
from dyar_ai_engine.canonical import evaluate as ev
from dyar_ai_engine.canonical.__main__ import main
from dyar_ai_engine.canonical.apply import (
    canonicalize_contracted,
    canonicalize_prices,
    map_path,
)
from dyar_ai_engine.canonical.build import build, explain_unmatched
from dyar_ai_engine.canonical.datasets import (
    applicability_rows,
    catalogue_rows,
    matching_rows,
    write_dataset,
)
from dyar_ai_engine.canonical.embed import cosine_pairs, embed
from dyar_ai_engine.canonical.lexicon import ACTIONS, CONTRASTS, MATERIALS, SPELLING, SYNONYMS
from dyar_ai_engine.canonical.mapping import (
    IdentityMap,
    SourceItem,
    build_identity_map,
    canonical_id,
    compare,
    compare_all,
    states,
)
from dyar_ai_engine.canonical.normalize import (
    describe,
    fold_letters,
    normalize_item_text,
    unit_class,
)
from dyar_ai_engine.canonical.projects import development_ids, development_records
from dyar_ai_engine.canonical.review import (
    DECISIONS,
    SHEET,
    import_decisions,
    resolve_approvals,
    review_pairs,
    write_review_workbook,
)
from dyar_ai_engine.canonical.terminology import external_overlap, synonym_support
from dyar_ai_engine.etl.taxonomy import catalog_key, classify_family, normalize_description
from dyar_ai_engine.mvp.infer import InferenceContext
from dyar_ai_engine.mvp.predict import CANONICAL_PIPELINE, run_predict
from dyar_ai_engine.mvp.retrieve import load_index

PROJECTS = ("anon-p1", "anon-p2", "anon-p3")
TILE = "توريد وتركيب سيراميك ارضيات صالة العرض 60x60"


@pytest.fixture(autouse=True)
def _default_etl(monkeypatch) -> None:
    monkeypatch.delenv("DYAR_ETL_VERSION", raising=False)


def _item(text: str, unit: str = "m2", *projects: str) -> SourceItem:
    folded = normalize_description(text)
    key = catalog_key(classify_family(folded), "", unit, folded)
    return SourceItem(key, folded, unit, frozenset(projects or ("anon-p1",)))


def _relation(left: str, right: str, units: tuple[str, str] = ("m2", "m2")) -> tuple | None:
    pair = compare(_item(left, units[0]), _item(right, units[1], "anon-p2"))
    return (pair.relation, pair.reason) if pair else None


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("دهان حوائط الصالة", "دهان حوائط الصاله"),
        ("أرضيات بورسلين ٦٠×٦٠", "ارضيات بورسلان 60 * 60"),
        ("حوائط + أسقف", "حوائط و اسقف"),
        ("كابل 2.50 مم", "كابل 2.5مم"),
        ("تركيب: باركيه (كامل).", "تركيب باركيه كامل"),
        ("سيراميك متر مربع", "سراميك م2"),
        ("مرآة حمّام", "مراه حمام"),
    ],
)
def test_documented_spelling_rules_make_texts_equal(left: str, right: str) -> None:
    assert normalize_item_text(left) == normalize_item_text(right)


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("بلاط 60x60", "بلاط 60x120"),
        ("كابل 2.5 مم", "كابل 25 مم"),
        ("خصم 5%", "خصم 5"),
        ("ماسوره 1/2 بوصه", "ماسوره 12 بوصه"),
        ("باب خشب", "باب خشب زان"),
        ("دهان حوائط", "طلاء حوائط"),
    ],
)
def test_normalization_keeps_numbers_words_and_synonyms_apart(left: str, right: str) -> None:
    assert normalize_item_text(left) != normalize_item_text(right)


def test_lexicon_entries_are_already_folded() -> None:
    """An unfolded entry would never match anything."""
    words = [word for table in (SPELLING, SYNONYMS) for row in table.items() for word in
             (row[0], *row[1])]
    words += [word for table in (MATERIALS, ACTIONS) for row in table.values() for word in row]
    words += [word for sides in CONTRASTS.values() for side in sides for word in side]
    assert [word for word in words if fold_letters(word) != word] == []


def test_units_unify_notation_but_never_invent_one() -> None:
    assert unit_class("مط") == unit_class("م.ط") == unit_class("LM") == "lm"
    assert unit_class("م٢") == "m2"
    assert unit_class("") == unit_class("unknown") == unit_class(None) == ""
    assert unit_class("مقط") != unit_class("عدد")


def test_only_identical_text_unit_and_size_is_confirmed() -> None:
    assert _relation("بلاط سيراميك حوائط", "بلاط سراميك حوائط")[0] == "confirmed_equivalent"
    assert _relation("وزرة رخام", "وزره رخام", ("مط", "lm"))[0] == "confirmed_equivalent"


@pytest.mark.parametrize(
    ("left", "right", "reason"),
    [
        (TILE, TILE.replace("60x60", "60x120"), "different_dimension_or_number"),
        ("تركيب ارضيات رخام مستورد", "تركيب ارضيات جرانيت مستورد", "different_material"),
        ("تجهيز حمام الدور", "تجهيز مطبخ الدور", "different_room"),
        ("عزل حراري للسطح العلوي", "عزل رطوبه للسطح العلوي", "different_insulation"),
        ("توريد باركيه المانى فاخر", "تركيب باركيه المانى فاخر", "different_scope_of_work"),
        ("ستاره قماش بالموتور", "ستاره قماش بدون الموتور", "different_exclusion"),
        ("لوحه acme للتحكم الذكي", "لوحه zenit للتحكم الذكي", "different_code_or_brand"),
    ],
)
def test_stated_differences_stay_distinct(left: str, right: str, reason: str) -> None:
    assert _relation(left, right) == ("distinct_specification", reason)


def test_same_text_with_other_unit_is_distinct_and_missing_unit_needs_review() -> None:
    assert _relation("باب خشب", "باب خشب", ("m2", "pcs")) == (
        "distinct_specification",
        "different_unit",
    )
    assert _relation("باب خشب", "باب خشب", ("pcs", "")) == (
        "candidate_review",
        "same_text_unit_not_stated",
    )
    # Two rows that both lack a unit are not proof of the same unit.
    assert compare(
        SourceItem("a", "باب خشب", "", frozenset({"x"})),
        SourceItem("b", "باب خشب", "unknown", frozenset({"y"})),
    ).relation == "candidate_review"


def test_synonyms_and_embeddings_only_propose() -> None:
    assert _relation("دهان حوائط المدخل", "طلاء حوائط المدخل") == (
        "candidate_review",
        "synonyms",
    )
    left = _item("كسوة واجهة المبنى حجر")
    right = _item("تكسيات المبنى الواجهة بالحجر الطبيعي", "m2", "anon-p2")
    assert compare(left, right) is None
    assert compare(left, right, cosine=0.999).relation == "candidate_review"
    assert compare(_item("نجفه"), _item("ماسوره", "m2", "anon-p2"), cosine=0.999) is None


@pytest.mark.parametrize("variant", ["بويه", "الطلاء", "لياسة", "وزرات", "باللوحات"])
def test_prefix_letters_inside_lexicon_words_survive(variant: str) -> None:
    known = {word for row in SYNONYMS.items() for word in (row[0], *row[1])}
    assert describe(variant, "m2").stems <= known
    assert describe(variant, "m2").synonym_stems <= set(SYNONYMS)


def test_identity_is_a_pure_function_of_one_row() -> None:
    items = [_item("دهان أ"), _item("دهان ب", "m2", "anon-p2"), _item(TILE, "m2", "anon-p3")]
    full = build_identity_map(items)
    for item in items:
        alone = build_identity_map([item])
        assert alone.resolve(item.catalog_key) == full.resolve(item.catalog_key)
        assert full.resolve(item.catalog_key) == canonical_id(item.description, item.unit)


def test_fold_map_drops_approvals_that_rest_on_held_out_wording() -> None:
    private = _item("طلاء حوائط المدخل", "m2", "anon-p1")
    shared = _item("دهان حوائط المدخل", "m2", "anon-p2", "anon-p3")
    pair = [(private.catalog_key, shared.catalog_key)]
    full = build_identity_map([private, shared], approved=pair)
    assert full.resolve(private.catalog_key) == full.resolve(shared.catalog_key)
    fold = build_identity_map([private, shared], approved=pair, held_out="anon-p1")
    assert fold.resolve(private.catalog_key) != fold.resolve(shared.catalog_key)
    other = build_identity_map([private, shared], approved=pair, held_out="anon-p3")
    assert other.resolve(private.catalog_key) == other.resolve(shared.catalog_key)


def test_four_states_and_reasons() -> None:
    items = [
        _item("بلاط سيراميك حوائط", "m2", "anon-p1"),
        _item("بلاط سراميك حوائط", "m2", "anon-p2"),
        _item("دهان حوائط المدخل", "m2", "anon-p1"),
        _item("طلاء حوائط المدخل", "m2", "anon-p2"),
        _item(TILE, "m2", "anon-p1"),
        _item(TILE.replace("60x60", "60x120"), "m2", "anon-p2"),
        _item("نافوره ديكوريه بالحديقه", "pcs", "anon-p3"),
    ]
    pairs = compare_all(items)
    state = states(items, pairs)
    assert [state[item.catalog_key] for item in items] == [
        "confirmed_equivalent", "confirmed_equivalent",
        "candidate_review", "candidate_review",
        "distinct_specification", "distinct_specification",
        "genuinely_unique",
    ]
    reasons = explain_unmatched(items, pairs)
    assert [reasons[item.catalog_key] for item in items[::2]] == [
        "spelling_or_format", "synonyms", "dimension_or_size", "no_counterpart_found",
    ]


def test_approval_cannot_join_distinct_items_through_a_third() -> None:
    small = _item("ارضيات خشب للصالة 10 مم", "m2", "anon-p1")
    large = _item("ارضيات خشب للصالة 20 مم", "m2", "anon-p2")
    bare = _item("ارضيات خشب للصالة", "m2", "anon-p3")
    pairs = compare_all([small, large, bare])
    candidates = {p.pair_id: "same" for p in pairs if p.relation == "candidate_review"}
    assert len(candidates) == 2
    approved, refused = resolve_approvals(pairs, candidates)
    assert (len(approved), len(refused)) == (1, 1)
    merged = build_identity_map([small, large, bare], approved=approved)
    assert merged.resolve(small.catalog_key) != merged.resolve(large.catalog_key)


def _rows(column: str, *rows: tuple) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "anon_id": anon,
                "catalog_key": key,
                f"{column}.presence": "missing" if value is None else "present",
                f"{column}.value": value,
                f"{column}.original": value,
            }
            for anon, key, value in rows
        ]
    )


def test_lines_merging_inside_a_project_add_up_and_unknown_stays_unknown() -> None:
    identity = IdentityMap({"a": "c", "b": "c"})
    known = _rows(
        "quantity", ("p1", "a", "9"), ("p1", "a", "2"), ("p1", "b", "3"), ("p2", "a", "7")
    )
    merged = canonicalize_contracted(known, identity)
    assert merged.groupby("anon_id")["quantity.value"].agg(list).to_dict() == {
        "p1": ["5"],
        "p2": ["7"],
    }
    partial = canonicalize_contracted(
        _rows("quantity", ("p1", "a", "2"), ("p1", "b", None)), identity
    )
    assert partial["quantity.presence"].tolist() == ["missing"]
    assert partial["quantity.value"].tolist() == [None]
    rates = _rows("amount", ("p1", "a", "10"), ("p1", "b", "20"), ("p1", "a|labor", "4"))
    paid = canonicalize_prices(rates, identity, known)
    assert dict(zip(paid["catalog_key"], paid["amount.value"], strict=True)) == {
        "c": "16",
        "c|labor": "4",
    }


def _write_tables(root: Path, extra: dict[str, str] | None = None) -> dict[str, str]:
    """Three invented projects. `extra` adds items to single projects."""
    wording = {
        "anon-p1": ["دهان بلاستيك حوائط", "بلاط سيراميك حوائط", "نافوره ديكوريه بالحديقه"],
        "anon-p2": ["دهان بلاستيك حوائط", "بلاط سراميك حوائط", "طلاء بلاستيك حوائط"],
        "anon-p3": ["دهان بلاستيك حوائط", "بلاط سيراميك حوايط"],
    }
    for anon, text in (extra or {}).items():
        wording.setdefault(anon, []).append(text)
    quantities, prices, catalog = [], [], {}
    for anon, texts in wording.items():
        for index, text in enumerate(texts, 1):
            item = _item(text, "m2", anon)
            key = item.catalog_key
            quantities.append((anon, key, str(index * 10)))
            prices.append((anon, key, "100"))
            catalog[key] = {
                "catalog_key": key,
                "family": classify_family(text),
                "spec": "",
                "description_normalized": item.description,
                "unit": "m2",
            }
    directory = root / "etl" / "v2"
    directory.mkdir(parents=True, exist_ok=True)
    _rows("quantity", *quantities).to_parquet(directory / "contracted_quantities.parquet")
    _rows("amount", *prices).to_parquet(directory / "price_history.parquet")
    pd.DataFrame(catalog.values()).to_parquet(directory / "boq_catalog.parquet")
    (root / "audit").mkdir(exist_ok=True)
    (root / "audit" / "holdout-lock.json").write_text(
        json.dumps({"anon_id": "anon-locked", "development_anon_ids": list(PROJECTS)}),
        encoding="utf-8",
    )
    return {row["description_normalized"]: key for key, row in catalog.items()}


def test_strict_merge_reaches_the_index_only_through_the_canonical_pipeline(tmp_path) -> None:
    _write_tables(tmp_path)
    identity, _, summary = build(tmp_path)
    assert summary["coarseness"]["groups_joining_different_text_or_unit"] == 0
    assert summary["coarseness"]["identities_before"] == 6
    assert summary["coarseness"]["identities_after"] == 4
    assert summary["unmatched_joined_by_confirmed_rules"] == 3
    info = tmp_path / "info.txt"
    info.write_text("synthetic", encoding="utf-8")

    def _run(pipeline: str):
        return run_predict(
            artifact_root=tmp_path, drawing=None, design=None, info=info,
            pipeline=pipeline, emit_excel=False,
        ).result

    default, canonical = _run("v1sel_v2qty"), _run(CANONICAL_PIPELINE)
    assert len(default.lines) == 1
    assert {line.item_code for line in canonical.lines} == {
        identity.resolve(default.lines[0].item_code),
        canonical_id("بلاط سيراميك حوائط", "m2"),
    }
    with pytest.raises(ValueError, match="only applies"):
        run_predict(
            artifact_root=tmp_path, drawing=None, design=None, info=info, identity=identity,
            pipeline="v1sel_v2qty",
        )


def test_empty_map_changes_nothing(tmp_path) -> None:
    _write_tables(tmp_path)
    plain = load_index(tmp_path, exclude_anon_id="anon-p1", holdout_anon_id="anon-locked")
    mapped = load_index(
        tmp_path, exclude_anon_id="anon-p1", holdout_anon_id="anon-locked",
        identity=IdentityMap({}),
    )
    assert mapped == plain


def test_canonical_pipeline_needs_a_current_map(tmp_path) -> None:
    _write_tables(tmp_path)
    info = tmp_path / "info.txt"
    info.write_text("synthetic", encoding="utf-8")
    arguments = {"artifact_root": tmp_path, "drawing": None, "design": None, "info": info}
    with pytest.raises(FileNotFoundError, match="build"):
        run_predict(**arguments, pipeline=CANONICAL_PIPELINE)
    build(tmp_path)
    stale = json.loads(map_path(tmp_path).read_text(encoding="utf-8")) | {"lexicon_version": "0"}
    map_path(tmp_path).write_text(json.dumps(stale), encoding="utf-8")
    with pytest.raises(ValueError, match="rebuild"):
        run_predict(**arguments, pipeline=CANONICAL_PIPELINE)


def _review(root: Path) -> tuple[Path, list, list]:
    items, pairs = _review_inputs(root)
    chosen = review_pairs(items, pairs, {item.catalog_key: Decimal("50") for item in items})
    return write_review_workbook(root / "review.xlsx", items, chosen, {}), items, pairs


def _review_inputs(root: Path) -> tuple[list, list]:
    from dyar_ai_engine.canonical.build import load_items

    _write_tables(root)
    items, _ = load_items(root)
    return items, compare_all(items)


def _decide(path: Path, value: str | None, *, column: int = 10) -> None:
    book = load_workbook(path)
    book[SHEET].cell(2, column).value = value
    book.save(path)


def test_review_workbook_is_arabic_and_starts_undecided(tmp_path) -> None:
    path, items, pairs = _review(tmp_path)
    sheet = load_workbook(path)[SHEET]
    assert sheet.sheet_view.rightToLeft
    assert sheet.max_row >= 2
    assert all(sheet.cell(row, 10).value is None for row in range(2, sheet.max_row + 1))
    assert sheet.data_validations.dataValidation[0].formula1.strip('"').split(",") == list(
        DECISIONS
    )
    assert import_decisions(path, items, pairs)["decisions"] == {}


def test_owner_decisions_round_trip_and_apply(tmp_path, monkeypatch, capsys) -> None:
    path, items, pairs = _review(tmp_path)
    _decide(path, "نفس البند")
    monkeypatch.setenv("DYAR_ARTIFACT_ROOT", str(tmp_path))
    before = len(set(build(tmp_path)[0].canonical.values()))
    assert main(["review-import", str(path)]) == 0
    assert json.loads(capsys.readouterr().out)["applied"] == 1
    after = IdentityMap.load(map_path(tmp_path))
    assert len(set(after.canonical.values())) == before - 1


def test_unsure_and_different_never_merge(tmp_path) -> None:
    for answer in ("غير متأكد", "بند مختلف"):
        path, items, pairs = _review(tmp_path)
        _decide(path, answer)
        payload = import_decisions(path, items, pairs)
        decisions = {key: row["decision"] for key, row in payload["decisions"].items()}
        assert len(decisions) == 1
        assert resolve_approvals(pairs, decisions)[0] == []


@pytest.mark.parametrize(
    ("value", "column", "message"),
    [("ربما", 10, "unknown decision"), ("نص آخر", 2, "changed"), ("p:0", 12, "not an open")],
)
def test_tampered_workbook_is_rejected(tmp_path, value, column, message) -> None:
    path, items, pairs = _review(tmp_path)
    _decide(path, "نفس البند")
    _decide(path, value, column=column)
    with pytest.raises(ValueError, match=message):
        import_decisions(path, items, pairs)


def test_formula_like_descriptions_are_written_as_text(tmp_path) -> None:
    left = SourceItem("a", "=1+1 دهان حوائط المدخل", "m2", frozenset({"x"}))
    right = SourceItem("b", "=1+1 طلاء حوائط المدخل", "m2", frozenset({"y"}))
    pairs = compare_all([left, right])
    path = write_review_workbook(tmp_path / "r.xlsx", [left, right], pairs, {})
    assert load_workbook(path)[SHEET]["B2"].data_type == "s"


def test_selection_f1_and_random_control() -> None:
    keys = {"p1": {"a", "x"}, "p2": {"a", "y"}, "p3": {"a", "z"}}
    assert ev.unmatched(keys) == 3
    assert ev.selection_f1(keys) == pytest.approx(2 / 3)
    joined = ev.relabel(keys, ev.merged_labels([("x", "y"), ("y", "z")]))
    assert ev.unmatched(joined) == 0
    assert ev.selection_f1(joined) == 1.0
    items = [
        SourceItem(key, f"بند {key}", "m2", frozenset({project}))
        for project, key in zip(keys, "xyz", strict=True)
    ]
    control = ev.random_merge_control(items, keys, 1, draws=20)
    assert control["f1_mean"] == ev.random_merge_control(items, keys, 1, draws=20)["f1_mean"]


def test_evaluation_scores_both_label_spaces_without_held_out_text(tmp_path, monkeypatch) -> None:
    _write_tables(tmp_path)
    info = tmp_path / "info.txt"
    info.write_text("synthetic", encoding="utf-8")

    class _Record:
        def __init__(self, anon: str) -> None:
            self.anon_id = anon

    monkeypatch.setattr(ev, "development_records", lambda *_: [_Record(p) for p in PROJECTS])
    monkeypatch.setattr(ev, "_inputs", lambda _record: (None, None, info))
    payload = ev.run_evaluation(
        data_root=tmp_path, artifact_root=tmp_path, drive_folder_id="x",
        identity=build(tmp_path)[0],
    )
    assert payload["etl_version"] == "v2"
    macro = payload["macro"]
    assert macro["canonical_new_targets"] == macro["canonical_new_targets_held_out_excluded"]
    assert macro["canonical_new_targets"]["f1"] > macro["default_old_targets"]["f1"]
    assert all(
        row["training_identities_changed_by_held_out_text"] == 0
        for row in payload["held_out_influence"]
    )


def test_projects_come_from_the_explicit_list_and_the_locked_folder_is_untouched(
    tmp_path, monkeypatch
) -> None:
    tree = tmp_path / "tree"
    opened, locked = "Open", "Locked"
    for name in (opened, locked):
        (tree / name).mkdir(parents=True)
        (tree / name / "info.txt").write_text(name, encoding="utf-8")
    ids = {name: anonymous_project_id("drive-real", name) for name in (opened, locked)}
    (tmp_path / "audit").mkdir()
    (tmp_path / "audit" / "holdout-lock.json").write_text(
        json.dumps({"anon_id": ids[locked], "development_anon_ids": [ids[opened]]}),
        encoding="utf-8",
    )
    tables = tmp_path / "etl" / "v2"
    tables.mkdir(parents=True)
    pd.DataFrame(
        [{"anon_id": ids[name], "relative_path": name} for name in (opened, locked)]
    ).to_parquet(tables / "projects.parquet")
    pd.DataFrame([{"anon_id": "x"}]).to_parquet(tables / "contracted_quantities.parquet")
    (tree / locked / "info.txt").chmod(0)
    touched: list[str] = []
    original = Path.iterdir
    monkeypatch.setattr(
        Path, "iterdir", lambda self: touched.append(self.name) or original(self)
    )
    records = development_records(tree, tmp_path, development_ids(tmp_path))
    assert [record.relative_path for record in records] == [opened]
    assert locked not in touched and tree.name not in touched
    with pytest.raises(RuntimeError, match="not in the development list"):
        development_records(tree, tmp_path, [ids[locked]])


def test_datasets_mark_every_label_and_keep_prices_out(tmp_path) -> None:
    _write_tables(tmp_path)
    identity, pairs, _ = build(tmp_path)
    contracted = pd.read_parquet(tmp_path / "etl" / "v2" / "contracted_quantities.parquet")
    catalog = pd.read_parquet(tmp_path / "etl" / "v2" / "boq_catalog.parquet")
    items, _ = _review_inputs(tmp_path)
    rows = matching_rows(items, pairs, {})
    status = {row["state"]: (row["label"], row["label_status"]) for row in rows}
    assert status["confirmed_equivalent"] == (1, "derived")
    assert status["candidate_review"] == (None, "unresolved")
    entry = write_dataset(tmp_path / "out", "item_matching", rows, {})
    assert entry["rows"] == len(rows)
    table = applicability_rows(
        contracted, catalog, identity, {name: InferenceContext() for name in PROJECTS}, {}
    )
    assert len(table) == len(PROJECTS) * len(set(identity.canonical.values()))
    absent = [row for row in table if not row["label"]]
    assert {row["quantity_state"] for row in absent} == {"not_in_boq"}
    assert all(row["quantity"] is None for row in absent)
    assert not any("price" in name or "rate" in name for name in table[0])
    with pytest.raises(ValueError, match="carries a label"):
        write_dataset(
            tmp_path / "bad", "item_matching", [{**rows[0], "label": 1,
                                                 "label_status": "unresolved"}], {}
        )


def _catalogue() -> pd.DataFrame:
    rows = [
        ("c1", "طلاء مائي 5 لتر", "water paint 5 l"),
        ("c2", "طلاء مائي 10 لتر", "water paint 10 l"),
        ("c3", "طلاء زيتي", "oil paint"),
        ("c4", "دهان مائي", "water paint"),
        ("c5", "دهان زيتي", "oil paint"),
        ("c6", "دهان معدني", "metal paint"),
        ("c7", "مسمار صلب", "steel nail"),
        ("c8", "برغي صلب", "steel screw"),
    ]
    return pd.DataFrame(
        [
            {
                "resource_code": code, "name_ar": arabic, "name_en": english,
                "unit_ar": "لتر", "unit_en": "l", "type": "Material", "category": "Finishing",
            }
            for code, arabic, english in rows
        ]
    )


def test_external_text_supports_synonyms_but_is_never_a_project_item() -> None:
    support = synonym_support(_catalogue())
    assert support["طلا -> دهان"]["status"] == "supported"
    assert support["بويه -> دهان"]["status"] == "too_rare"
    rows = catalogue_rows(_catalogue(), ("Finishing",))
    negatives = [row for row in rows if row["label"] == 0]
    assert [row["label_rule"] for row in negatives] == ["different_dimension_or_number"]
    assert {row["projects_a"] for row in rows} == {"[]"}
    overlap = external_overlap([_item("دهان مائي")], {"catalogue": _catalogue()["name_ar"]})
    assert overlap["catalogue"]["project_items_with_identical_text"] == 1


def test_cosine_pairs_are_sorted_and_thresholded() -> None:
    vectors = np.array([[1.0, 0.0], [1.0, 0.0], [0.0, 1.0]])
    assert cosine_pairs(["b", "a", "c"], vectors, minimum=0.9) == {("a", "b"): 1.0}


def _evidence(path: Path, rows: list[tuple[str, str, str, str]]) -> Path:
    frame = pd.DataFrame(
        [
            {
                "project": project,
                "catalog_key": key,
                "billing_evidence": billing,
                "largest_billed_quantity": quantity,
            }
            for project, key, billing, quantity in rows
        ]
    )
    frame.to_csv(path, index=False)
    return path


def test_billing_status_splits_unmatched_occurrences(tmp_path) -> None:
    from dyar_ai_engine.canonical.billing import (
        load_evidence,
        occurrence_status,
        unmatched_by_status,
    )

    ids = ("anon-aaa1", "anon-bbb2")
    contracted = pd.DataFrame(
        [
            {"anon_id": ids[0], "catalog_key": "shared", "quantity.presence": "present"},
            {"anon_id": ids[1], "catalog_key": "shared", "quantity.presence": "present"},
            {"anon_id": ids[0], "catalog_key": "only-here", "quantity.presence": "missing"},
            {"anon_id": ids[1], "catalog_key": "billed-here", "quantity.presence": "zero"},
        ]
    )
    path = _evidence(
        tmp_path / "billing.csv",
        [
            ("aaa1", "only-here", "not billed", ""),
            ("bbb2", "billed-here", "billed", "4"),
        ],
    )
    status = occurrence_status(contracted, load_evidence(path, ids))
    assert unmatched_by_status(contracted, status) == {
        "contracted": 0,
        "billed_without_contracted_quantity": 1,
        "never_billed": 1,
        "unresolved": 0,
    }


def test_never_billed_lines_are_provisional_positives(tmp_path) -> None:
    _write_tables(tmp_path)
    identity, _, _ = build(tmp_path)
    contracted = pd.read_parquet(tmp_path / "etl" / "v2" / "contracted_quantities.parquet")
    catalog = pd.read_parquet(tmp_path / "etl" / "v2" / "boq_catalog.parquet")
    key = str(contracted.iloc[0]["catalog_key"])
    anon = str(contracted.iloc[0]["anon_id"])
    billing = {
        (str(row["anon_id"]), str(row["catalog_key"])): "contracted"
        for row in contracted.drop_duplicates(["anon_id", "catalog_key"]).to_dict("records")
    }
    billing[(anon, key)] = "never_billed"
    table = applicability_rows(
        contracted,
        catalog,
        identity,
        {name: InferenceContext() for name in PROJECTS},
        {},
        billing,
    )
    marked = [
        row
        for row in table
        if row["project_id"] == anon
        and row["canonical_id"] == identity.resolve(key)
        and row["label"] == 1
    ]
    assert marked and marked[0]["billing_status"] == "never_billed"
    assert marked[0]["label_status"] == "provisional"
    contracted_rows = [
        row for row in table if row["label"] == 1 and row["billing_status"] == "contracted"
    ]
    assert contracted_rows
    assert {row["label_status"] for row in contracted_rows} == {"actual"}


def test_review_ranks_real_amounts_before_frequency() -> None:
    wide_left = _item("دهان حوائط المدخل", "m2", "anon-p1")
    wide_right = _item("طلاء حوائط المدخل", "m2", "anon-p2", "anon-p3")
    paid_left = _item("محاره حوائط المدخل", "m2", "anon-p1")
    paid_right = _item("بياض حوائط المدخل", "m2", "anon-p2")
    items = [wide_left, wide_right, paid_left, paid_right]
    pairs = compare_all(items)
    ranked = review_pairs(
        items,
        pairs,
        {paid_left.catalog_key: Decimal("10")},
        real={paid_left.catalog_key, paid_right.catalog_key},
    )
    assert ranked[0].left in {paid_left.catalog_key, paid_right.catalog_key}


def test_embedder_refuses_unpinned_weights(tmp_path) -> None:
    pytest.importorskip("onnxruntime")
    pytest.importorskip("tokenizers")
    (tmp_path / "model.onnx").write_bytes(b"x")
    (tmp_path / "tokenizer.json").write_bytes(b"x")
    with pytest.raises(ValueError, match="checksum"):
        embed(["synthetic"], home=tmp_path)
