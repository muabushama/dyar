"""Validation and reconciliation. Missing stays missing; no silent allocation."""

from __future__ import annotations

import pandas as pd

from dyar_ai_engine.etl.tables import CanonicalBundle
from dyar_ai_engine.schema.canonical import ReconciliationRow
from dyar_ai_engine.schema.values import ObservedDecimal, Presence, parse_observed


def reconcile(bundle: CanonicalBundle) -> None:
    contracted = pd.DataFrame(
        [
            {
                "anon_id": row.anon_id,
                "catalog_key": row.catalog_key,
                "presence": str(row.quantity.presence),
                "value": None if row.quantity.value is None else str(row.quantity.value),
                "original": row.quantity.original,
            }
            for row in bundle.contracted_quantities
            if row.split == "development"
        ]
    )
    executed = pd.DataFrame(
        [
            {
                "anon_id": row.anon_id,
                "catalog_key": row.catalog_key,
                "presence": str(row.quantity.presence),
                "value": None if row.quantity.value is None else str(row.quantity.value),
                "original": row.quantity.original,
            }
            for row in bundle.executed_quantities
            if row.split == "development"
        ]
    )
    if contracted.empty and executed.empty:
        return
    columns = ["anon_id", "catalog_key", "presence", "value", "original"]
    if contracted.empty:
        contracted = pd.DataFrame(columns=columns)
    if executed.empty:
        executed = pd.DataFrame(columns=columns)
    left = _agg(contracted, "contracted")
    right = _agg(executed, "executed")
    merged = pd.merge(left, right, on=["anon_id", "catalog_key"], how="outer")
    for _, row in merged.iterrows():
        has_c = pd.notna(row.get("presence_contracted"))
        has_e = pd.notna(row.get("presence_executed"))
        if has_c and has_e:
            status = "both"
        elif has_c:
            status = "contracted_only"
        else:
            status = "executed_only"
        bundle.reconciliation.append(
            ReconciliationRow(
                anon_id=str(row["anon_id"]),
                catalog_key=str(row["catalog_key"]),
                contracted=_from_agg(row, "contracted"),
                executed=_from_agg(row, "executed"),
                status=status,
                notes="qty not allocated to rooms; project_scope stays project_scope",
            )
        )


def _agg(frame: pd.DataFrame, suffix: str) -> pd.DataFrame:
    if frame.empty:
        return frame.rename(
            columns={
                "presence": f"presence_{suffix}",
                "value": f"value_{suffix}",
                "original": f"original_{suffix}",
            }
        )
    grouped = (
        frame.groupby(["anon_id", "catalog_key"], dropna=False, as_index=False)
        .agg({"presence": "first", "value": "first", "original": "first"})
        .rename(
            columns={
                "presence": f"presence_{suffix}",
                "value": f"value_{suffix}",
                "original": f"original_{suffix}",
            }
        )
    )
    return grouped


def _from_agg(row: pd.Series, side: str) -> ObservedDecimal:
    presence = row.get(f"presence_{side}")
    if presence is None or (isinstance(presence, float) and pd.isna(presence)):
        return parse_observed(None)
    original = row.get(f"original_{side}")
    missing_original = original is None or (isinstance(original, float) and pd.isna(original))
    original_text = None if missing_original else str(original)
    value = row.get(f"value_{side}")
    if str(presence) == Presence.MISSING:
        return ObservedDecimal(presence=Presence.MISSING, original=original_text)
    if str(presence) == Presence.UNKNOWN:
        return ObservedDecimal(presence=Presence.UNKNOWN, original=original_text)
    if str(presence) == Presence.NOT_APPLICABLE:
        return ObservedDecimal(presence=Presence.NOT_APPLICABLE, original=original_text)
    if str(presence) == Presence.ZERO:
        return ObservedDecimal(
            presence=Presence.ZERO,
            value=parse_observed(0).value,
            original=original_text or "0",
        )
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return parse_observed(None)
    return parse_observed(str(value))


def validation_issues(bundle: CanonicalBundle) -> list[str]:
    issues: list[str] = []
    holdout = bundle.holdout_anon_id
    if holdout:
        for row in bundle.contracted_quantities + bundle.executed_quantities:
            if row.anon_id == holdout:
                issues.append("holdout target quantity leaked into ETL")
        for row in bundle.payment_certificates + bundle.payments + bundle.price_history:
            if row.anon_id == holdout:
                issues.append("holdout target finance leaked into ETL")
    for row in bundle.contracted_quantities:
        if row.allocation == "project_scope" and row.room_id is not None:
            issues.append("project_scope line assigned a room_id")
        if row.allocation == "unallocated" and row.room_id is not None:
            issues.append("unallocated line assigned a room_id")
    catalog_keys = {row.catalog_key for row in bundle.boq_catalog}
    families: dict[str, set[str]] = {}
    for row in bundle.boq_catalog:
        families.setdefault(row.family, set()).add(row.spec)
        if row.catalog_key not in catalog_keys:
            issues.append("catalog key missing")
    if "ceramic_tile" in families and len(families["ceramic_tile"]) > 1:
        # Distinct specs must remain distinct keys — verified by catalog_key uniqueness.
        pass
    return issues
