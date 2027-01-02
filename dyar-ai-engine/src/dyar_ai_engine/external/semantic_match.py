"""Commercially permitted multilingual BOQ matcher. Specification differences stay distinct."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from dyar_ai_engine.canonical.lexicon import MATERIALS, SPELLING, SYNONYMS
from dyar_ai_engine.canonical.mapping import SourceItem, compare, conflict
from dyar_ai_engine.canonical.normalize import describe, normalize_item_text
from dyar_ai_engine.etl.taxonomy import load_extra_synonyms, set_extra_synonyms
from dyar_ai_engine.external.records import sha256_file

MATCH_THRESHOLD = 0.78
UNCERTAIN_BAND = 0.05
UNIT_ALIASES = {
    "m": "lm",
    "lm": "lm",
    "مط": "lm",
    "m2": "m2",
    "sm": "m2",
    "sqm": "m2",
    "m3": "m3",
    "t": "t",
    "ton": "t",
    "kg": "kg",
    "pcs": "pcs",
    "pc": "pcs",
    "l": "l",
    "ltr": "l",
    "لتر": "l",
    "set": "set",
    "مجموعة": "set",
}
SIDE_WORDS = {
    "internal": ("internal", "داخلي", "داخليه"),
    "external": ("external", "خارجي", "خارجيه"),
}
SURFACE_WORDS = {
    "floor": ("floor", "floors", "ارضيات", "ارضيه"),
    "wall": ("wall", "walls", "حوائط", "حايط", "جدران"),
    "ceiling": ("ceiling", "ceilings", "اسقف", "سقف"),
}
ROOM_WORDS = {
    "bathroom": ("bathroom", "toilet", "حمام", "حمامات", "تواليت"),
    "kitchen": ("kitchen", "مطبخ", "مطابخ"),
    "bedroom": ("bedroom", "نوم"),
    "living": ("living", "reception", "صاله", "ريسبشن", "معيشه"),
    "terrace": ("terrace", "balcony", "تراس", "بلكونه"),
}


def _item(text: str, unit: str | None, key: str) -> SourceItem:
    return SourceItem(catalog_key=key, description=text, unit=unit or "", projects=frozenset())


def match_unit(unit: str | None) -> str:
    raw = str(unit or "").strip().lower().replace(".", "")
    if not raw or raw in {"unknown", "nan", "none"}:
        return ""
    compact = raw.replace("قطعة", "pcs").replace(" ", "")
    if compact in UNIT_ALIASES:
        return UNIT_ALIASES[compact]
    if compact.endswith("pcs") and compact[:-3].isdigit():
        return compact
    if compact.endswith("m") and compact[:-1].isdigit():
        return compact
    return UNIT_ALIASES.get(raw, raw)


def _has_arabic(text: str) -> bool:
    return any("\u0600" <= char <= "\u06ff" for char in text)


def _label_hits(text: str, table: dict[str, tuple[str, ...]]) -> set[str]:
    folded = normalize_item_text(text)
    hits = set()
    for name, words in table.items():
        if any(normalize_item_text(word) in folded for word in words):
            hits.add(name)
    return hits


def specification_blocks(
    left: str, left_unit: str | None, right: str, right_unit: str | None
) -> str | None:
    """Return a conflict reason when size, unit, room/surface, or material disagree."""
    unit_a, unit_b = match_unit(left_unit), match_unit(right_unit)
    if unit_a and unit_b and unit_a != unit_b:
        return "different_unit"
    a = describe(left, None)
    b = describe(right, None)
    stated = conflict(a, b)
    if stated and stated != "different_unit":
        return stated
    left_side, right_side = _label_hits(left, SIDE_WORDS), _label_hits(right, SIDE_WORDS)
    if left_side and right_side and left_side != right_side:
        return "different_side"
    left_surface = _label_hits(left, SURFACE_WORDS)
    right_surface = _label_hits(right, SURFACE_WORDS)
    if left_surface and right_surface and left_surface != right_surface:
        return "different_surface"
    rooms_a = _label_hits(left, ROOM_WORDS) | {
        name for name, sides in a.contrasts if name == "room" for _ in sides
    }
    rooms_b = _label_hits(right, ROOM_WORDS) | {
        name for name, sides in b.contrasts if name == "room" for _ in sides
    }
    if rooms_a and rooms_b and rooms_a != rooms_b:
        return "different_room"
    return None


def _pair_label_rows(
    matching: pd.DataFrame, turkey: pd.DataFrame, uganda: pd.DataFrame
) -> pd.DataFrame:
    rows: list[dict[str, Any]] = []
    cwicr = matching[matching["source"] == "cwicr"].copy()
    for record in cwicr.to_dict("records"):
        if pd.isna(record.get("label")):
            continue
        rows.append(
            {
                "pair_id": record["pair_id"],
                "source": "cwicr",
                "group": str(record["split_group"]),
                "text_a": str(record["text_a"]),
                "text_b": str(record["text_b"]),
                "unit_a": None if pd.isna(record.get("unit_a")) else str(record["unit_a"]),
                "unit_b": None if pd.isna(record.get("unit_b")) else str(record["unit_b"]),
                "label": int(record["label"]),
                "label_rule": str(record.get("label_rule") or ""),
            }
        )
    lines = turkey[turkey["row_role"] == "line"] if "row_role" in turkey.columns else turkey
    turkey_rows = lines.to_dict("records")
    for index, record in enumerate(turkey_rows):
        arabic = str(record.get("description_ar") or "")
        english = str(record.get("description_en") or record.get("description_source") or "")
        unit = None if pd.isna(record.get("unit")) else str(record["unit"])
        item_id = str(record["item_id"])
        if arabic and english:
            rows.append(
                {
                    "pair_id": f"turkey:{item_id}:parallel",
                    "source": "zenodo-17952418",
                    "group": f"turkey:{item_id}",
                    "text_a": arabic,
                    "text_b": english,
                    "unit_a": unit,
                    "unit_b": unit,
                    "label": 1,
                    "label_rule": "same_item_translation",
                }
            )
        if index + 1 < len(turkey_rows):
            other = turkey_rows[index + 1]
            other_en = str(other.get("description_en") or other.get("description_source") or "")
            other_unit = None if pd.isna(other.get("unit")) else str(other["unit"])
            if arabic and other_en and item_id != str(other["item_id"]):
                rows.append(
                    {
                        "pair_id": f"turkey:{item_id}:neg",
                        "source": "zenodo-17952418",
                        "group": f"turkey:{item_id}",
                        "text_a": arabic,
                        "text_b": other_en,
                        "unit_a": unit,
                        "unit_b": other_unit,
                        "label": 0,
                        "label_rule": "different_turkey_item",
                    }
                )
    uganda_lines = uganda[uganda["row_role"] == "line"] if "row_role" in uganda.columns else uganda
    ug_rows = uganda_lines.to_dict("records")
    for index, record in enumerate(ug_rows[:-1]):
        left = str(record.get("description_source") or "")
        right = str(ug_rows[index + 1].get("description_source") or "")
        if not left or not right or left == right:
            continue
        rows.append(
            {
                "pair_id": f"uganda:{record['item_id']}:neg",
                "source": "figshare-30225241",
                "group": f"uganda:{record['item_id']}",
                "text_a": left,
                "text_b": right,
                "unit_a": None if pd.isna(record.get("unit")) else str(record["unit"]),
                "unit_b": None
                if pd.isna(ug_rows[index + 1].get("unit"))
                else str(ug_rows[index + 1]["unit"]),
                "label": 0,
                "label_rule": "different_uganda_item",
            }
        )
    return pd.DataFrame(rows)


def _group_split(groups: pd.Series, *, seed: int = 20270102) -> pd.Series:
    unique = sorted(set(groups.astype(str)))
    rng = np.random.default_rng(seed)
    order = list(unique)
    rng.shuffle(order)
    n = len(order)
    test_n = max(1, int(round(0.2 * n)))
    val_n = max(1, int(round(0.1 * n)))
    assignment = {}
    for index, group in enumerate(order):
        if index < test_n:
            assignment[group] = "test"
        elif index < test_n + val_n:
            assignment[group] = "val"
        else:
            assignment[group] = "train"
    return groups.astype(str).map(assignment)


def expand_terminology(text: str) -> str:
    """Add Arabic construction spelling and synonym tokens. Specification words stay."""
    folded = normalize_item_text(text)
    extra: list[str] = []
    tables = (SPELLING, SYNONYMS, {name: words for name, words in MATERIALS.items()})
    for table in tables:
        for canon, variants in table.items():
            tokens = (canon, *variants)
            if any(token and token in folded for token in tokens):
                extra.extend(str(token) for token in tokens if token)
    if extra:
        return f"{folded} {' '.join(dict.fromkeys(extra))}"
    return folded


def _tfidf_score(vectorizer: TfidfVectorizer, left: str, right: str) -> float:
    matrix = vectorizer.transform([expand_terminology(left), expand_terminology(right)])
    return float(cosine_similarity(matrix[0], matrix[1])[0, 0])


def score_pair(
    left: str,
    right: str,
    *,
    unit_a: str | None,
    unit_b: str | None,
    vectorizer: TfidfVectorizer,
    embed_left: np.ndarray | None = None,
    embed_right: np.ndarray | None = None,
) -> dict[str, Any]:
    blocked = specification_blocks(left, unit_a, right, unit_b)
    lexical = compare(
        _item(left, unit_a, "a"),
        _item(right, unit_b, "b"),
    )
    lexical_score = 0.0 if lexical is None else float(lexical.lexical)
    tfidf = _tfidf_score(vectorizer, left, right)
    embed = None
    if embed_left is not None and embed_right is not None:
        embed = float(np.dot(embed_left, embed_right))
    cross = _has_arabic(left) != _has_arabic(right)
    if embed is not None and cross:
        score = 0.8 * embed + 0.2 * tfidf
    elif embed is not None:
        score = (lexical_score + tfidf + embed) / 3.0
    else:
        score = (lexical_score + tfidf) / 2.0
    decision, reason = decide(score, blocked, MATCH_THRESHOLD)
    return {
        "score": round(float(score), 6),
        "lexical": round(lexical_score, 6),
        "tfidf": round(tfidf, 6),
        "embedding": None if embed is None else round(embed, 6),
        "decision": decision,
        "reason": reason,
        "blocked": blocked,
        "cross_lingual": cross,
    }


def decide(score: float, blocked: str | None, threshold: float) -> tuple[str, str]:
    if blocked:
        return "unmatched", blocked
    if score >= threshold:
        return "matched", "score_above_threshold"
    if score >= threshold - UNCERTAIN_BAND:
        return "unmatched", "uncertain"
    return "unmatched", "below_threshold"


def choose_threshold(frame: pd.DataFrame) -> float:
    """Pick a threshold on validation only. Uncertain scores stay unmatched."""
    best = MATCH_THRESHOLD
    best_key = (-1.0, -1.0, -1.0)
    for step in range(70, 96):
        threshold = step / 100.0
        decided = frame.copy()
        applied = [
            decide(float(score), None if pd.isna(blocked) else str(blocked), threshold)
            for score, blocked in zip(decided["score"], decided["blocked"], strict=True)
        ]
        decided["decision"] = [item[0] for item in applied]
        decided["reason"] = [item[1] for item in applied]
        stats = _precision(decided)
        precision = stats["precision"]
        recall = stats["recall"] or 0.0
        predicted = stats["predicted_matches"]
        if predicted == 0 or precision is None:
            continue
        key = (float(precision), float(recall), threshold)
        if key > best_key:
            best_key = key
            best = threshold
    return best


def apply_threshold(frame: pd.DataFrame, threshold: float) -> pd.DataFrame:
    out = frame.copy()
    applied = [
        decide(
            float(score),
            None if pd.isna(blocked) else str(blocked),
            threshold,
        )
        for score, blocked in zip(out["score"], out["blocked"], strict=True)
    ]
    out["decision"] = [item[0] for item in applied]
    out["reason"] = [item[1] for item in applied]
    return out


def _precision(frame: pd.DataFrame) -> dict[str, object]:
    predicted = frame[frame["decision"] == "matched"]
    true_pos = int(((predicted["label"] == 1)).sum()) if len(predicted) else 0
    precision = (true_pos / len(predicted)) if len(predicted) else None
    positives = frame[frame["label"] == 1]
    recall = (
        float((positives["decision"] == "matched").sum() / len(positives))
        if len(positives)
        else None
    )
    spec = frame[
        frame["label_rule"].isin(
            [
                "different_dimension_or_number",
                "different_unit",
                "different_material",
                "different_room",
            ]
        )
    ]
    collapsed = int((spec["decision"] == "matched").sum()) if len(spec) else 0
    return {
        "pairs": int(len(frame)),
        "predicted_matches": int(len(predicted)),
        "true_positive_matches": true_pos,
        "precision": None if precision is None else round(precision, 6),
        "recall": None if recall is None else round(recall, 6),
        "unmatched": int((frame["decision"] != "matched").sum()),
        "uncertain": int((frame["reason"] == "uncertain").sum()),
        "specification_pairs": int(len(spec)),
        "specification_collapsed": collapsed,
    }


def _maybe_embed(texts: list[str]) -> dict[str, np.ndarray] | None:
    try:
        from dyar_ai_engine.canonical.embed import embed, model_home, verify
    except Exception:
        return None
    home = model_home()
    if not (home / "model.onnx").is_file():
        return None
    try:
        verify(home)
        vectors = embed(texts)
    except Exception:
        return None
    return {text: vectors[index] for index, text in enumerate(texts)}


def _match_catalog(
    catalog: pd.DataFrame,
    candidates: list[dict[str, Any]],
    *,
    vectorizer: TfidfVectorizer,
    use_embeddings: bool,
    threshold: float,
) -> list[dict[str, Any]]:
    queries = [str(text) for text in catalog["description_normalized"].astype(str)]
    cand_texts = [row["text"] for row in candidates]
    query_matrix = vectorizer.transform([normalize_item_text(text) for text in queries])
    cand_matrix = vectorizer.transform([normalize_item_text(text) for text in cand_texts])
    tfidf = cosine_similarity(query_matrix, cand_matrix)
    embed_sim = None
    vectors = None
    if use_embeddings:
        vectors = _maybe_embed(sorted(set(queries) | set(cand_texts)))
        if vectors is not None:
            query_vec = np.vstack([vectors[text] for text in queries])
            cand_vec = np.vstack([vectors[text] for text in cand_texts])
            embed_sim = query_vec @ cand_vec.T
    out = []
    for index, record in enumerate(catalog.to_dict("records")):
        query = queries[index]
        unit = None if pd.isna(record.get("unit")) else str(record["unit"])
        order = np.argsort(-tfidf[index])[:25]
        best = None
        for cand_index in order:
            candidate = candidates[int(cand_index)]
            embed_left = None
            embed_right = None
            if embed_sim is not None and vectors is not None:
                embed_left = vectors[query]
                embed_right = vectors[candidate["text"]]
            result = score_pair(
                query,
                candidate["text"],
                unit_a=unit,
                unit_b=candidate["unit"],
                vectorizer=vectorizer,
                embed_left=embed_left,
                embed_right=embed_right,
            )
            decision, reason = decide(float(result["score"]), result["blocked"], threshold)
            result = {**result, "decision": decision, "reason": reason}
            if best is None or result["score"] > best["score"]:
                best = {
                    **result,
                    "candidate": candidate["text"],
                    "candidate_source": candidate["source"],
                }
        out.append(
            {
                "catalog_key": record["catalog_key"],
                "matched": bool(best and best["decision"] == "matched"),
                "reason": None if best is None else best["reason"],
                "score": None if best is None else best["score"],
                "candidate_source": None if best is None else best["candidate_source"],
            }
        )
    return out


def train_semantic_matcher(
    *,
    matching_path: Path,
    turkey_path: Path,
    uganda_path: Path,
    synonyms_path: Path,
    dyar_catalog_path: Path,
    dyar_matching_path: Path,
    out_dir: Path,
) -> dict[str, Any]:
    set_extra_synonyms([])
    synonyms_loaded = load_extra_synonyms(synonyms_path) if synonyms_path.is_file() else 0
    matching = pd.read_parquet(matching_path)
    turkey = pd.read_parquet(turkey_path)
    uganda = pd.read_parquet(uganda_path)
    pairs = _pair_label_rows(matching, turkey, uganda)
    pairs["split"] = _group_split(pairs["group"])
    train = pairs[pairs["split"] == "train"]
    corpus = (
        train["text_a"].astype(str).tolist()
        + train["text_b"].astype(str).tolist()
        + turkey.get("description_ar", pd.Series(dtype=str)).astype(str).tolist()
        + turkey.get("description_en", pd.Series(dtype=str)).astype(str).tolist()
        + uganda.get("description_source", pd.Series(dtype=str)).astype(str).tolist()
    )
    vectorizer = TfidfVectorizer(
        analyzer="char_wb", ngram_range=(3, 5), min_df=1, max_features=8000
    )
    vectorizer.fit([normalize_item_text(text) for text in corpus if str(text).strip()])

    unique_texts = sorted(set(pairs["text_a"].astype(str)) | set(pairs["text_b"].astype(str)))
    embeddings = _maybe_embed(unique_texts)

    scored_rows = []
    for record in pairs.to_dict("records"):
        left = str(record["text_a"])
        right = str(record["text_b"])
        scored = score_pair(
            left,
            right,
            unit_a=record["unit_a"],
            unit_b=record["unit_b"],
            vectorizer=vectorizer,
            embed_left=None if embeddings is None else embeddings.get(left),
            embed_right=None if embeddings is None else embeddings.get(right),
        )
        scored_rows.append({**record, **scored})
    scored = pd.DataFrame(scored_rows)
    threshold = choose_threshold(scored[scored["split"] == "val"])
    scored = apply_threshold(scored, threshold)

    catalog = pd.read_parquet(dyar_catalog_path)
    dyar_pairs = pd.read_parquet(dyar_matching_path)
    dyar_eval = dyar_pairs[dyar_pairs["source"] == "dyar_development_boq"].copy()
    dyar_eval = dyar_eval[dyar_eval["label"].notna()]
    dyar_texts = sorted(
        set(catalog["description_normalized"].astype(str))
        | set(dyar_eval["text_a"].astype(str))
        | set(dyar_eval["text_b"].astype(str))
    )
    dyar_embeddings = _maybe_embed(dyar_texts) if embeddings is not None else None
    dyar_scored = []
    for record in dyar_eval.to_dict("records"):
        left = str(record["text_a"])
        right = str(record["text_b"])
        result = score_pair(
            left,
            right,
            unit_a=None if pd.isna(record.get("unit_a")) else str(record["unit_a"]),
            unit_b=None if pd.isna(record.get("unit_b")) else str(record["unit_b"]),
            vectorizer=vectorizer,
            embed_left=None if dyar_embeddings is None else dyar_embeddings.get(left),
            embed_right=None if dyar_embeddings is None else dyar_embeddings.get(right),
        )
        dyar_scored.append(
            {
                "pair_id": record["pair_id"],
                "label": int(record["label"]),
                "label_rule": str(record.get("label_rule") or ""),
                **result,
            }
        )
    dyar_frame = apply_threshold(pd.DataFrame(dyar_scored), threshold)

    external_texts = []
    for record in turkey.to_dict("records"):
        if str(record.get("row_role") or "line") != "line":
            continue
        external_texts.append(
            {
                "source": "zenodo-17952418",
                "text": str(record.get("description_ar") or ""),
                "unit": None if pd.isna(record.get("unit")) else str(record["unit"]),
            }
        )
        external_texts.append(
            {
                "source": "zenodo-17952418",
                "text": str(record.get("description_en") or ""),
                "unit": None if pd.isna(record.get("unit")) else str(record["unit"]),
            }
        )
    for record in uganda.to_dict("records"):
        external_texts.append(
            {
                "source": "figshare-30225241",
                "text": str(record.get("description_source") or ""),
                "unit": None if pd.isna(record.get("unit")) else str(record["unit"]),
            }
        )
    cwicr_texts = matching[matching["source"] == "cwicr"]
    for record in cwicr_texts.to_dict("records"):
        external_texts.append({"source": "cwicr", "text": str(record["text_a"]), "unit": None})
        external_texts.append({"source": "cwicr", "text": str(record["text_b"]), "unit": None})

    unique_external = []
    seen_external: set[tuple[str, str, str | None]] = set()
    for row in external_texts:
        key = (row["source"], row["text"], row["unit"])
        if not row["text"].strip() or key in seen_external:
            continue
        seen_external.add(key)
        unique_external.append(row)
    catalog_matches = _match_catalog(
        catalog,
        unique_external,
        vectorizer=vectorizer,
        use_embeddings=embeddings is not None,
        threshold=threshold,
    )
    catalog_frame = pd.DataFrame(catalog_matches)

    out_dir.mkdir(parents=True, exist_ok=True)
    model_path = out_dir / "boq_semantic_matcher.joblib"
    joblib.dump(
        {
            "vectorizer": vectorizer,
            "threshold": threshold,
            "uncertain_band": UNCERTAIN_BAND,
            "synonyms_loaded": synonyms_loaded,
            "embeddings_used": embeddings is not None,
        },
        model_path,
    )
    metrics = {
        "task": "multilingual_boq_semantic_match",
        "cpu_only": True,
        "paid_inference": False,
        "trained_on_dyar": False,
        "dyar_used_for": "matching_evaluation_only",
        "synonyms_loaded": synonyms_loaded,
        "embeddings_used": embeddings is not None,
        "threshold": threshold,
        "threshold_chosen_on": "validation_grouped_by_source",
        "uncertain_stays_unmatched": True,
        "split": "grouped_by_source_item",
        "train": _precision(scored[scored["split"] == "train"]),
        "val": _precision(scored[scored["split"] == "val"]),
        "test": _precision(scored[scored["split"] == "test"]),
        "by_source_test": {
            source: _precision(part)
            for source, part in scored[scored["split"] == "test"].groupby("source")
        },
        "dyar_pair_evaluation": _precision(dyar_frame) if len(dyar_frame) else {},
        "dyar_catalog_items": int(len(catalog_frame)),
        "dyar_catalog_confident_matches": int(catalog_frame["matched"].sum())
        if len(catalog_frame)
        else 0,
        "foreign_prices_converted_to_egp": False,
        "artifact": str(model_path),
        "sha256": sha256_file(model_path),
    }
    (out_dir / "boq_semantic_matcher.metrics.json").write_text(
        json.dumps(metrics, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    scored.to_csv(out_dir / "matcher_pair_scores.csv", index=False)
    return metrics
