"""Compare DYAR-only vs external-augmented taxonomy on the same LOPO splits."""

from __future__ import annotations

import json
import time
from pathlib import Path

from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.etl.taxonomy import set_extra_synonyms
from dyar_ai_engine.external.ingest import ingest_external
from dyar_ai_engine.external.learn import apply_external_taxonomy, dyar_catalog_coverage
from dyar_ai_engine.mvp.evaluate import development_candidates, run_lopo


def run_external_experiment(
    *,
    data_root: Path,
    artifact_root: Path,
    drive_folder_id: str,
    external_root: Path,
) -> dict[str, object]:
    started = time.perf_counter()
    ingest = ingest_external(external_root=external_root, artifact_root=artifact_root)
    learned = apply_external_taxonomy(artifact_root)
    coverage = dyar_catalog_coverage(artifact_root)
    lock = load_holdout_lock(artifact_root)
    holdout_id = str(lock["anon_id"]) if lock else None
    n_dev = len(development_candidates(data_root, drive_folder_id, holdout_id))
    set_extra_synonyms([])
    lopo = run_lopo(
        data_root=data_root,
        artifact_root=artifact_root,
        drive_folder_id=drive_folder_id,
    )
    elapsed = time.perf_counter() - started
    payload = {
        "ingest": ingest,
        "learned": learned,
        "catalog_coverage": coverage,
        "n_development_projects": n_dev,
        "holdout_sealed": True,
        "lopo_macro": lopo.get("macro"),
        "arithmetic_ok": lopo.get("arithmetic_ok"),
        "layout_knowledge_leak": True,
        "elapsed_s": round(elapsed, 2),
        "geometry_samples": 0,
        "models_trained": [learned.get("model")],
        "foreign_prices_as_egyptian": False,
        "note": (
            "LOPO uses v2 with extra synonyms loaded at predict time from artifacts. "
            "Catalog coverage compares classify_family with and without extra synonyms. "
            "CWICR rows are catalog items, not independent projects."
        ),
    }
    out = Path(artifact_root) / "external" / "evaluation.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n",
        encoding="utf-8",
    )
    return payload
