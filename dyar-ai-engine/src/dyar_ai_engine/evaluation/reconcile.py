"""Independent certificate reconciliation. Amounts stay out of the returned report."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.etl.versions import etl_root
from dyar_ai_engine.evaluation.metrics import relative_error
from dyar_ai_engine.mvp.types import PredictionResult

ZERO = Decimal("0")


def reconcile_project(
    result: PredictionResult,
    *,
    artifact_root: Path,
    project_id: str,
    etl_version: str,
) -> dict[str, object]:
    root = etl_root(artifact_root, etl_version)
    certificates = pd.read_parquet(root / "payment_certificates.parquet")
    rows = certificates[certificates["anon_id"] == project_id]
    independent = [
        Decimal(str(row["total.value"]))
        for row in rows.to_dict("records")
        if str(row.get("total.presence")) == "present" and row.get("total.value") not in (None, "")
    ]
    if not independent:
        return {
            "supported": False,
            "reason": "no independent certificate total is present for this project",
            "certificates": int(len(rows)),
        }
    predicted = result.project_total
    if predicted is None:
        return {
            "supported": False,
            "reason": "the prediction has no complete project total",
            "certificates": int(len(rows)),
            "independent_totals": len(independent),
        }
    # Several independent totals on one project are successive or partial sheets.
    target = independent[-1]
    return {
        "supported": True,
        "certificates": int(len(rows)),
        "independent_totals": len(independent),
        "relative_error": float(relative_error(predicted, target)),
        "partial_sheet_risk": len(independent) > 1 or len(rows) > 1,
        "note": "ratio only; certificate amounts are not reported",
    }


def priced_boq_total(targets_value: Decimal | None) -> Decimal | None:
    return targets_value
