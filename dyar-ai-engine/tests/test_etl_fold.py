import pytest

from dyar_ai_engine.etl.fold import FoldTokenVocabulary


def test_fit_rejects_holdout_project() -> None:
    vocab = FoldTokenVocabulary(min_df=1)
    with pytest.raises(ValueError, match="holdout"):
        vocab.fit({"anon-dev": ["paint"], "anon-hold": ["secret-token"]}, holdout_id="anon-hold")


def test_holdout_tokens_do_not_enter_vocabulary() -> None:
    vocab = FoldTokenVocabulary(min_df=1)
    texts = {"anon-a": ["ceramic tile living"], "anon-b": ["paint kitchen"]}
    vocab.fit(texts, holdout_id="anon-hold")
    assert "secret" not in vocab.vocabulary
    assert "ceramic" in vocab.vocabulary
    filtered = vocab.transform("secret ceramic holdout-only")
    assert "secret" not in filtered
    assert "ceramic" in filtered
    assert "anon-hold" not in vocab.fitted_project_ids
