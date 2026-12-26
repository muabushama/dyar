from pathlib import Path

import pytest

from dyar_ai_engine.drive.errors import DrivePathTraversalError
from dyar_ai_engine.drive.paths import disambiguate_name, resolve_under_root, sanitize_segment


def test_preserves_arabic_and_english_names() -> None:
    assert sanitize_segment("مشروع-الفيلا") == "مشروع-الفيلا"
    assert sanitize_segment("Villa-A drawings") == "Villa-A drawings"


def test_rejects_path_traversal_names() -> None:
    for name in ("..", "../secret", "..\\secret", "a/b", "a\\b", ".", "\x00x", ""):
        with pytest.raises(DrivePathTraversalError):
            sanitize_segment(name)


def test_resolve_under_root_blocks_escape(tmp_path: Path) -> None:
    root = tmp_path / "data"
    root.mkdir()
    resolved = resolve_under_root(root, "مشروع/file.pdf")
    assert resolved.is_relative_to(root.resolve())
    with pytest.raises(DrivePathTraversalError):
        resolve_under_root(root, "../outside.txt")


def test_duplicate_name_disambiguation() -> None:
    taken: set[str] = set()
    first = disambiguate_name("BOQ.xlsx", "fileidAA11", taken)
    second = disambiguate_name("BOQ.xlsx", "fileidBB22", taken)
    assert first == "BOQ.xlsx"
    assert second != first
    assert "fileidBB" in second
