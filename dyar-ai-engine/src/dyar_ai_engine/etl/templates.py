"""Private owner-completion templates. Written outside git."""

from __future__ import annotations

import json
from pathlib import Path

from dyar_ai_engine.audit.identity import ProjectRecord
from dyar_ai_engine.etl.tables import CanonicalBundle


def write_owner_templates(
    *,
    records: list[ProjectRecord],
    bundle: CanonicalBundle,
    artifact_root: Path,
) -> dict[str, str]:
    directory = artifact_root / "owner-templates"
    directory.mkdir(parents=True, exist_ok=True)
    metadata = [
        {
            "anon_id": record.anon_id,
            "split": "holdout" if record.holdout else "development",
            "property_type": "unknown",
            "location": "unknown",
            "indoor_area": "unknown",
            "outdoor_area": "unknown",
            "roof_area": "unknown",
            "floors": "unknown",
            "room_count": "unknown",
            "finishing_scope": "unknown",
            "value_kind": "unknown",
        }
        for record in records
        if not record.holdout
    ]
    files = {
        "project-metadata.json": metadata,
        "price-dates.json": [
            {
                "anon_id": row.anon_id,
                "catalog_key": row.catalog_key,
                "amount_presence": str(row.amount.presence),
                "effective_date": "unknown",
                "date_kind": "unknown",
            }
            for row in bundle.price_history
            if row.split == "development" and not row.price_date_original
        ][:200],
        "boq-mapping.json": [
            {
                "catalog_key": row.catalog_key,
                "family": row.family,
                "unit": row.unit,
                "description_normalized": row.description_normalized,
                "review_status": "unmapped" if row.family == "other" else "candidate",
            }
            for row in bundle.boq_catalog
        ],
        "engineering-measurements.json": [
            {
                "anon_id": record.anon_id,
                "indoor_area_m2": "unknown",
                "outdoor_area_m2": "unknown",
                "roof_area_m2": "unknown",
                "verified_scale": "unknown",
                "room_count": "unknown",
                "value_kind": "unknown",
            }
            for record in records
            if not record.holdout
        ],
        "financial-rules.json": [
            {
                "rule": name,
                "status": "needs_owner_approval",
                "value_kind": "unknown",
            }
            for name in (
                "discount_policy",
                "variation_policy",
                "payment_application",
                "material_labor_split",
                "certificate_netting",
            )
        ],
        "missing-original-boq.json": [
            {
                "anon_id": record.anon_id,
                "original_boq_present": False,
                "notes": "owner to attach original contracted BOQ if it exists",
            }
            for record in records
            if not record.holdout
        ],
    }
    written: dict[str, str] = {}
    for name, payload in files.items():
        path = directory / name
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        written[name] = str(path)
    return written
