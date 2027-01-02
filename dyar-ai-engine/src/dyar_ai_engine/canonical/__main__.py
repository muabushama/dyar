"""python -m dyar_ai_engine.canonical <command>. Private outputs stay under DYAR_ARTIFACT_ROOT."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from dyar_ai_engine.canonical.apply import MAP_FILE, load_saved_map, source_items
from dyar_ai_engine.canonical.billing import (
    EVIDENCE_NAME,
    kept_occurrences,
    load_evidence,
    occurrence_status,
)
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
from dyar_ai_engine.etl.versions import resolve_etl_version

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


def _evidence_path(root: Path, given: Path | None) -> Path | None:
    if given is not None:
        return given
    local = root / "canonical" / EVIDENCE_NAME
    return local if local.is_file() else None


def _billing(root: Path, given: Path | None) -> tuple[dict | None, dict | None]:
    path = _evidence_path(root, given)
    if path is None:
        return None, None
    data = _context(root)
    evidence = load_evidence(path, data["ids"])
    return evidence, occurrence_status(data["contracted"], evidence)


def cmd_evaluate(
    root: Path, data_root: Path, folder: str, evidence: Path | None
) -> dict[str, object]:
    from dyar_ai_engine.canonical.evaluate import run_evaluation
    from dyar_ai_engine.canonical.review import resolve_approvals

    approved = resolve_approvals(_context(root)["pairs"], _decisions(root))[0]
    identity = load_saved_map(root)
    listed = run_evaluation(
        data_root=data_root,
        artifact_root=root,
        drive_folder_id=folder,
        identity=identity,
        approved=approved,
    )
    write_json(root / "canonical" / f"evaluation-{listed['etl_version']}.json", listed)
    shown = ("etl_version", "target_rule", "macro", "micro", "held_out_influence", "arithmetic_ok")
    result = {key: listed[key] for key in shown}
    _, status = _billing(root, evidence)
    if status is not None:
        kept = kept_occurrences(status, contracted_or_billed=True)
        tight = run_evaluation(
            data_root=data_root,
            artifact_root=root,
            drive_folder_id=folder,
            identity=identity,
            approved=approved,
            kept=kept,
            target_rule="contracted_or_billed",
        )
        write_json(
            root / "canonical" / f"evaluation-{tight['etl_version']}-contracted-or-billed.json",
            tight,
        )
        result["contracted_or_billed"] = {key: tight[key] for key in shown}
    return result


def cmd_review_export(root: Path, limit: int, evidence: Path | None) -> dict[str, object]:
    from decimal import Decimal, InvalidOperation

    from dyar_ai_engine.canonical.billing import real_amount_keys
    from dyar_ai_engine.canonical.review import line_values, review_pairs, write_review_workbook

    data = _context(root)
    loaded, status = _billing(root, evidence)
    billed = None
    real = None
    if loaded is not None and status is not None:
        billed = {}
        for pair, row in loaded.items():
            raw = row.get("billed_quantity", "")
            if not raw:
                continue
            try:
                billed[pair] = Decimal(raw)
            except InvalidOperation:
                continue
        real = real_amount_keys(data["contracted"], status, loaded)
    values = line_values(data["contracted"], data["prices"], billed)
    chosen = review_pairs(data["items"], data["pairs"], values, limit=limit, real=real)
    path = write_review_workbook(root / REVIEW_FILE, data["items"], chosen, values)
    from dyar_ai_engine.canonical.matcher_review import (
        append_matcher_sheet,
        load_matcher,
        score_candidates,
    )

    by_key = {item.catalog_key: item for item in data["items"]}
    matcher = load_matcher(root / "external" / "boq_semantic_matcher.joblib")
    scored = score_candidates(by_key, chosen, matcher=matcher)
    append_matcher_sheet(path, scored)
    return {
        "workbook": path.name,
        "rows": len(chosen),
        "matcher_rows": len(scored),
        "auto_approved": 0,
    }


def cmd_review_import(root: Path, workbook: Path) -> dict[str, object]:
    from dyar_ai_engine.canonical.review import import_decisions

    data = _context(root)
    payload = import_decisions(workbook, data["items"], data["pairs"])
    write_json(root / DECISIONS_FILE, payload)
    _, _, summary = build(
        root, decisions=_decisions(root), evidence_path=_evidence_path(root, None)
    )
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
    root: Path,
    data_root: Path,
    folder: str,
    external_root: Path | None,
    evidence_path: Path | None,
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
                data["contracted"],
                data["catalog"],
                identity,
                contexts,
                evidence,
                _billing(root, evidence_path)[1],
            ),
            {
                **versions,
                "quantity_source": f"etl/{resolve_etl_version()}",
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
    build_cmd = sub.add_parser("build", help=f"Write {MAP_FILE} and a text-free summary")
    build_cmd.add_argument("--billing-evidence", type=Path, default=None)
    evaluate_cmd = sub.add_parser("evaluate", help="Five-arm LOPO in old and new label spaces")
    evaluate_cmd.add_argument("--billing-evidence", type=Path, default=None)
    export = sub.add_parser("review-export", help="Write the owner review workbook")
    export.add_argument("--limit", type=int, default=51)
    export.add_argument("--billing-evidence", type=Path, default=None)
    imported = sub.add_parser("review-import", help="Import a completed workbook and rebuild")
    imported.add_argument("workbook", type=Path)
    external = sub.add_parser("external", help="Measure what external text contributes")
    external.add_argument("--external-root", type=Path, required=True)
    external.add_argument("--boq", type=Path, default=None)
    tables = sub.add_parser("datasets", help="Write matching and applicability datasets")
    tables.add_argument("--external-root", type=Path, default=None)
    tables.add_argument("--billing-evidence", type=Path, default=None)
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
        result = build(
            root,
            decisions=_decisions(root),
            evidence_path=_evidence_path(root, args.billing_evidence),
        )[2]
    elif args.command == "evaluate":
        result = cmd_evaluate(root, data_root, folder, args.billing_evidence)
    elif args.command == "review-export":
        result = cmd_review_export(root, args.limit, args.billing_evidence)
    elif args.command == "review-import":
        result = cmd_review_import(root, args.workbook)
    elif args.command == "external":
        result = cmd_external(root, args.external_root, args.boq)
    else:
        result = cmd_datasets(
            root, data_root, folder, args.external_root, args.billing_evidence
        )
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
