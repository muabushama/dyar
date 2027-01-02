"""Lightweight taxonomy helper. Fit only on external catalog text, never DYAR holdout."""

from __future__ import annotations

from pathlib import Path

import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import RidgeClassifier
from sklearn.pipeline import Pipeline

from dyar_ai_engine.etl.taxonomy import classify_family, load_extra_synonyms, set_extra_synonyms


def apply_external_taxonomy(artifact_root: Path) -> dict[str, object]:
    syn = Path(artifact_root) / "external" / "extra_synonyms.json"
    n = load_extra_synonyms(syn)
    finishing = Path(artifact_root) / "external" / "finishing_items.parquet"
    model_note = "none"
    if finishing.is_file():
        frame = pd.read_parquet(finishing)
        labeled = frame[frame["family"] != "other"]
        if len(labeled) >= 20:
            pipe = Pipeline(
                [
                    ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=1, max_features=4000)),
                    ("clf", RidgeClassifier()),
                ]
            )
            pipe.fit(labeled["description_normalized"].astype(str), labeled["family"].astype(str))
            model_path = Path(artifact_root) / "external" / "family_ridge.joblib"
            try:
                import joblib

                joblib.dump(pipe, model_path)
                global _MODEL
                _MODEL = pipe
                model_note = str(model_path)
            except Exception:
                model_note = "fit-in-memory-not-persisted"
    return {"extra_synonyms": n, "model": model_note}


_MODEL = None


def suggest_family(description: str, artifact_root: Path, *, min_score: float = 0.15) -> str | None:
    global _MODEL
    path = Path(artifact_root) / "external" / "family_ridge.joblib"
    if _MODEL is None:
        if not path.is_file():
            return None
        import joblib

        _MODEL = joblib.load(path)
    text = str(description or "")
    if not text.strip():
        return None
    pred = str(_MODEL.predict([text])[0])
    scores = _MODEL.decision_function([text])
    peak = float(max(scores[0])) if hasattr(scores[0], "__len__") else float(scores[0])
    if peak < min_score:
        return None
    if pred == "other":
        return None
    return pred


def dyar_catalog_coverage(artifact_root: Path) -> dict[str, object]:
    catalog = Path(artifact_root) / "etl" / "v2" / "boq_catalog.parquet"
    if not catalog.is_file():
        raise FileNotFoundError(catalog)
    frame = pd.read_parquet(catalog)
    descriptions = frame.get(
        "description_normalized", frame.get("description", pd.Series(dtype=str))
    )
    set_extra_synonyms([])
    before = descriptions.astype(str).map(classify_family)
    syn = Path(artifact_root) / "external" / "extra_synonyms.json"
    load_extra_synonyms(syn)
    after = descriptions.astype(str).map(classify_family)
    ridge = descriptions.astype(str).map(
        lambda text: classify_family(text)
        if classify_family(text) != "other"
        else (suggest_family(text, artifact_root) or "other")
    )
    return {
        "n_catalog": int(len(frame)),
        "other_before": int((before == "other").sum()),
        "other_after_synonyms": int((after == "other").sum()),
        "other_after_ridge": int((ridge == "other").sum()),
        "reclassified_synonyms": int(((before == "other") & (after != "other")).sum()),
        "reclassified_ridge": int(((before == "other") & (ridge != "other")).sum()),
        "independent_projects": "unchanged_dyar_development_only",
    }
