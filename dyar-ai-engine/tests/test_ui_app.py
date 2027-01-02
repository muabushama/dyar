from pathlib import Path

import pytest

from dyar_ai_engine.mvp.vision_semantic import SEMANTIC_PROVIDER, VisionEvidence
from dyar_ai_engine.ui import app


class _Upload:
    name = "design.pdf"

    def getvalue(self) -> bytes:
        return b"%PDF-1.4"


class _FakeStreamlit:
    def __init__(self, *, semantic: bool) -> None:
        self.semantic = semantic
        self.errors: list[str] = []
        self.session_state: dict[str, object] = {}

    def subheader(self, *_args, **_kwargs) -> None:
        return

    def markdown(self, *_args, **_kwargs) -> None:
        return

    def spinner(self, *_args, **_kwargs):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_args) -> None:
        return

    def write(self, *_args, **_kwargs) -> None:
        return

    def text_input(self, *_args, **_kwargs) -> str:
        return "مشروع"

    def file_uploader(self, label: str, **_kwargs):
        return [_Upload()] if "التصميم" in label else []

    def checkbox(self, *_args, **_kwargs) -> bool:
        return self.semantic

    def button(self, *_args, **_kwargs) -> bool:
        return True

    def error(self, message: str) -> None:
        self.errors.append(message)

    def success(self, _message: str) -> None:
        return


@pytest.fixture
def calls(monkeypatch) -> list[object]:
    seen: list[object] = []

    class _Result:
        run_id = "est-20270101T000000Z-aaaaaaaaaaaa"

    def _estimate(request):
        seen.append(request)
        return _Result()

    monkeypatch.setattr(app, "estimate", _estimate)
    return seen


def _submit(monkeypatch, tmp_path: Path, *, semantic: bool) -> _FakeStreamlit:
    import sys

    fake = _FakeStreamlit(semantic=semantic)
    monkeypatch.setitem(sys.modules, "streamlit", fake)
    app._new(tmp_path)
    return fake


def test_form_uses_the_measured_default_strategy(monkeypatch, tmp_path: Path, calls) -> None:
    _submit(monkeypatch, tmp_path, semantic=False)
    assert calls[0].visual is False
    assert calls[0].strategy_config is None


def test_form_refuses_visual_candidates_without_saved_evidence(
    monkeypatch, tmp_path: Path, calls
) -> None:
    monkeypatch.setattr(app, "_cached_evidence", lambda *_args: None)
    fake = _submit(monkeypatch, tmp_path, semantic=True)
    assert calls == []
    assert fake.errors


def test_form_passes_saved_evidence(monkeypatch, tmp_path: Path, calls) -> None:
    evidence = VisionEvidence(provider=SEMANTIC_PROVIDER, vocabulary=["marble"], views=1)
    monkeypatch.setattr(app, "_cached_evidence", lambda *_args: evidence)
    monkeypatch.setattr(app, "_first_design_path", lambda *_args: tmp_path / "design.pdf")
    _submit(monkeypatch, tmp_path, semantic=True)
    assert calls[0].visual is True
