"""python -m dyar_ai_engine.canonical <command>. Private outputs stay under DYAR_ARTIFACT_ROOT."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from dyar_ai_engine.canonical.apply import MAP_FILE, load_saved_map, source_items
from dyar_ai_engine.canonical.build import build, embed_items, load_cosine
from dyar_ai_engine.canonical.mapping import compare_all
from dyar_ai_engine.canonical.projects import (
    development_ids,
    development_records,
    read_catalog,
    read_table,
    write_json,
)
from dyar_ai_engine.config import load_settings

DECISIONS_FILE = Path("canonical") / "owner-decisions.json"
REVIEW_FILE = Path("canonical") / "DYAR_Canonical_Item_Review.xlsx"
EXTERNAL_BOQ_COLUMNS = ("description_ar", "description_en", "description_source")


def _context(root: Path) -> dict:
    ids = development_ids(root)
    contracted = read_table(root, "contracted_quantities", ids)
    prices = read_table(root, "price_history", ids)
    catalog = read_catalog(root, contracted)
    items = source_items(contracted, catalog)
    pairs = compare_all(items, load_cosine(root, {item.catalog_key for item in items}))
    return {
        "ids": ids,
        "contracted": contracted,
        "prices": prices,
        "catalog": catalog,
        "items": items,
        "pairs": pairs,
    }


def _decisions(root: Path) -> dict:
    from dyar_ai_engine.canonical.review import load_decisions

    path = root / DECISIONS_FILE
    return load_decisions(path) if path.is_file() else {}


def cmd_evaluate(root: Path, data_root: Path, folder: str) -> dict[str, object]:
    from dyar_ai_engine.canonical.evaluate import run_evaluation
    from dyar_ai_engine.canonical.review import resolve_approvals

    payload = run_evaluation(
        data_root=data_root,
        artifact_root=root,
        drive_folder_id=folder,
        identity=load_saved_map(root),
        approved=resolve_approvals(_context(root)["pairs"], _decisions(root))[0],
    )
    write_json(root / "canonical" / "evaluation.json", payload)
    return {key: payload[key] for key in ("macro", "micro", "held_out_influence", "arithmetic_ok")}


def cmd_review_export(root: Path, limit: int) -> dict[str, object]:
    from dyar_ai_engine.canonical.review import line_values, review_pairs, write_review_workbook

    data = _context(root)
    values = line_values(data["contracted"], data["prices"])
    chosen = review_pairs(data["items"], data["pairs"], values, limit=limit)
    path = write_review_workbook(root / REVIEW_FILE, data["items"], chosen, values)
    return {"workbook": path.name, "rows": len(chosen)}


def cmd_review_import(root: Path, workbook: Path) -> dict[str, object]:
    from dyar_ai_engine.canonical.review import import_decisions

    data = _context(root)
    payload = import_decisions(workbook, data["items"], data["pairs"])
    write_json(root / DECISIONS_FILE, payload)
    _, _, summary = build(root, decisions=_decisions(root))
    return {
        "decided": len(payload["decisions"]),  # type: ignore[arg-type]
        "left_blank": payload["left_blank"],
        "applied": summary["owner_approved_pairs"],
        "refused": summary["owner_approvals_refused"],
    }


def cmd_external(root: Path, external_root: Path, boq: Path | None) -> dict[str, object]:
    import pandas as pd

    from dyar_ai_engine.canonical.terminology import (
        external_overlap,
        parallel_names,
        synonym_support,
    )

    names = parallel_names(external_root / "cwicr")
    sources = {"cwicr": [*names["name_ar"], *names["name_en"]]}
    if boq is not None:
        frame = pd.read_parquet(boq)
        lines = frame[frame["row_role"] == "line"]
        sources["zenodo-17952418"] = [
            str(value)
            for column in EXTERNAL_BOQ_COLUMNS
            for value in lines[column].dropna().unique()
        ]
    payload = {
        "synonym_support": synonym_support(names),
        "overlap": external_overlap(_context(root)["items"], sources),
    }
    write_json(root / "canonical" / "external-terminology.json", payload)
    return payload


def cmd_datasets(
    root: Path, data_root: Path, folder: str, external_root: Path | None, quantity_source: str
) -> dict[str, object]:
    from dyar_ai_engine.canonical import datasets as ds
    from dyar_ai_engine.canonical.terminology import parallel_names
    from dyar_ai_engine.drive.sync import dataset_tree_root
    from dyar_ai_engine.etl.taxonomy import load_extra_synonyms
    from dyar_ai_engine.external.ingest import FINISH_CATEGORIES
    from dyar_ai_engine.mvp.evaluate import _inputs
    from dyar_ai_engine.mvp.infer import extract_inference
    from dyar_ai_engine.mvp.render_pages import find_design_deck
    from dyar_ai_engine.mvp.vision_semantic import (
        ObservationCache,
        observe_deck,
        summarize_semantic,
    )

    load_extra_synonyms(root / "external" / "extra_synonyms.json")
    data = _context(root)
    identity = load_saved_map(root)
    records = development_records(
        dataset_tree_root(data_root, folder), root, data["ids"]
    )
    contexts, evidence, observations = {}, {}, {}
    cache = ObservationCache(root)
    for record in records:
        drawing, design, info = _inputs(record)
        contexts[record.anon_id] = extract_inference(info=info, drawing=drawing, design=design)
        deck = find_design_deck(
            [item.path for item in record.files if item.path.suffix.lower() == ".pdf"]
        )
        if deck is None:
            continue
        found, missing = observe_deck(deck[1], cache=cache, client=None)
        if missing:
            raise RuntimeError("vision cache incomplete; this command never runs inference")
        observations[record.anon_id] = found
        evidence[record.anon_id] = summarize_semantic(found, complete=True)
    matching = ds.matching_rows(data["items"], data["pairs"], _decisions(root))
    if external_root is not None:
        matching += ds.catalogue_rows(
            parallel_names(external_root / "cwicr"), FINISH_CATEGORIES
        )
    out = root / "canonical" / "datasets" / f"v{ds.DATASET_VERSION}"
    versions = {
        "mapping_version": identity.version,
        "normalization_version": identity.normalization_version,
        "lexicon_version": identity.lexicon_version,
        "projects": len(data["ids"]),
        "locked_project_used": False,
        "prices_included": False,
    }
    entries = {
        "item_matching": ds.write_dataset(out, "item_matching", matching, versions),
        "item_applicability": ds.write_dataset(
            out,
            "item_applicability",
            ds.applicability_rows(
                data["contracted"], data["catalog"], identity, contexts, evidence
            ),
            {
                **versions,
                "quantity_source": quantity_source,
                "vision_projects": len(evidence),
                "vision_views": sum(map(len, observations.values())),
            },
        ),
        "vision_observations": ds.write_dataset(
            out,
            "vision_observations",
            ds.vision_rows(observations),
            {**versions, "projects": len(observations)},
        ),
    }
    write_json(out / "manifest.json", entries)
    return entries


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="dyar-canonical", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("embed", help="Local embeddings of item texts (needs scripts/fetch_embedder.sh)")
    sub.add_parser("build", help=f"Write {MAP_FILE} and a text-free summary")
    sub.add_parser("evaluate", help="Five-arm LOPO in old and new label spaces")
    export = sub.add_parser("review-export", help="Write the owner review workbook")
    export.add_argument("--limit", type=int, default=60)
    imported = sub.add_parser("review-import", help="Import a completed workbook and rebuild")
    imported.add_argument("workbook", type=Path)
    external = sub.add_parser("external", help="Measure what external text contributes")
    external.add_argument("--external-root", type=Path, required=True)
    external.add_argument("--boq", type=Path, default=None)
    tables = sub.add_parser("datasets", help="Write matching and applicability datasets")
    tables.add_argument("--external-root", type=Path, default=None)
    tables.add_argument("--quantity-source", required=True, help="ETL commit of the quantities")
    args = parser.parse_args(argv)
    settings = load_settings()
    if settings.artifact_root_path is None:
        parser.error("DYAR_ARTIFACT_ROOT is not set")
    root = settings.artifact_root_path
    if args.command in {"evaluate", "datasets"} and settings.data_root_path is None:
        parser.error("DYAR_DATA_ROOT is not set")
    data_root = settings.data_root_path or Path()
    folder = settings.drive_folder_id
    result: object
    if args.command == "embed":
        result = {"embeddings": embed_items(root).name}
    elif args.command == "build":
        result = build(root, decisions=_decisions(root))[2]
    elif args.command == "evaluate":
        result = cmd_evaluate(root, data_root, folder)
    elif args.command == "review-export":
        result = cmd_review_export(root, args.limit)
    elif args.command == "review-import":
        result = cmd_review_import(root, args.workbook)
    elif args.command == "external":
        result = cmd_external(root, args.external_root, args.boq)
    else:
        result = cmd_datasets(
            root, data_root, folder, args.external_root, args.quantity_source
        )
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
