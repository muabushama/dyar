from pathlib import Path

from dyar_ai_engine.config import PLACEHOLDER_KEYS, parse_env_example
from dyar_ai_engine.privacy import is_excluded_path, iter_secret_like_values


def test_env_example_placeholders_are_empty(package_root: Path) -> None:
    values = parse_env_example(package_root / ".env.example")
    assert tuple(values) == PLACEHOLDER_KEYS
    assert iter_secret_like_values(values) == []


def test_gitignore_covers_private_trees(package_root: Path) -> None:
    text = (package_root / ".gitignore").read_text(encoding="utf-8")
    for token in ("data/", "raw/", "artifacts/", "models/", "secrets/", ".env"):
        assert token in text


def test_cursorignore_covers_private_trees(package_root: Path) -> None:
    text = (package_root / ".cursorignore").read_text(encoding="utf-8")
    for token in ("data/", "artifacts/", "models/", "secrets/"):
        assert token in text


def test_exclusion_helper(package_root: Path) -> None:
    assert is_excluded_path(package_root / "data" / "customer.xlsx", package_root=package_root)
    assert is_excluded_path(package_root / "secrets" / "key.pem", package_root=package_root)
    assert is_excluded_path(Path("/tmp/google-service-account.json"))
    assert not is_excluded_path(package_root / ".env.example", package_root=package_root)
    assert not is_excluded_path(
        package_root / "tests" / "fixtures" / "synthetic" / "boq_lines.csv",
        package_root=package_root,
    )
    assert is_excluded_path(package_root / "artifacts" / "pricing" / "price_book.sqlite")
    text = (package_root / ".gitignore").read_text(encoding="utf-8")
    assert "*.sqlite" in text
    assert "*.joblib" in text
    assert "*.cbm" in text
    assert "*.parquet" in text
