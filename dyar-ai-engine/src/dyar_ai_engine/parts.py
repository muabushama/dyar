"""Hybrid engine parts. Twelve active parts plus a future 3D hook namespace."""

from __future__ import annotations

from typing import Final

ENGINE_PARTS: Final[tuple[str, ...]] = (
    "ingestion_registry",
    "document_intelligence",
    "tabular_extraction",
    "drawing_geometry_2d",
    "quantity_takeoff",
    "catalog_matching",
    "predictive_estimation",
    "actuals_reconciliation",
    "provenance_privacy_audit",
    "evaluation_governance",
    "serving_interfaces",
    "three_d_engine_hooks",
)

assert len(ENGINE_PARTS) == 12


def require_known_part(name: str) -> str:
    if name not in ENGINE_PARTS:
        known = ", ".join(ENGINE_PARTS)
        raise ValueError(f"Unknown engine part {name!r}. Known: {known}")
    return name
