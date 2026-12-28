"""Phase 1 dataset engineering (ETL). Holdout targets stay sealed."""

from __future__ import annotations

from typing import Any

__all__ = ["run_etl"]


def __getattr__(name: str) -> Any:
    if name == "run_etl":
        from dyar_ai_engine.etl.pipeline import run_etl

        return run_etl
    raise AttributeError(name)
