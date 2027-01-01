"""Phase 7D: run local semantic vision on development renders and score A/B/C. Holdout sealed."""

from __future__ import annotations

import json
import os
from collections import Counter
from dataclasses import asdict
from pathlib import Path
from statistics import mean, median

from openpyxl import Workbook

from dyar_ai_engine.audit.identity import ProjectRecord
from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.audit.split import load_holdout_lock
from dyar_ai_engine.etl.taxonomy import load_extra_synonyms
from dyar_ai_engine.mvp.evaluate import (
    _inputs,
    _macro,
    _micro,
    actual_rows,
    development_candidates,
    load_price_map,
    score_run,
)
from dyar_ai_engine.mvp.excel_out import write_prediction_workbooks
from dyar_ai_engine.mvp.infer import extract_inference
from dyar_ai_engine.mvp.predict import PredictRun, run_predict
from dyar_ai_engine.mvp.render_pages import RenderDeck, RenderImage, find_design_deck
from dyar_ai_engine.mvp.retrieve import load_index
from dyar_ai_engine.mvp.select import jaccard, nearest_projects
from dyar_ai_engine.mvp.vision_semantic import (
    MODEL_ID,
    MODEL_LICENSE,
    PRESENT,
    PROBES,
    QUANTIZATION,
    LocalVlmClient,
    LocalVlmServer,
    ObservationCache,
    RenderObservation,
    VisionEvidence,
    observe_deck,
    summarize_opencv,
    summarize_semantic,
)

A = "v1sel_v2qty"
B = "v1sel_v2qty_opencv"
C = "v1sel_v2qty_semantic"
C_RETRIEVAL = "v1sel_v2qty_semantic_retrieval"
COMPARED = (A, B, C, C_RETRIEVAL)
PILOT_ROOMS = ("living", "bathroom", "bedroom", "kitchen")
# Rooms where a fixture is expected, used to score probes against the deck's own dividers.
FIXTURE_ROOMS = {
    "toilet": "bathroom",
    "washbasin": "bathroom",
    "shower": "bathroom",
    "bathtub": "bathroom",
    "kitchen_cabinets": "kitchen",
    "wardrobe": "bedroom",
}


def development_decks(
    *, data_root: Path, artifact_root: Path, drive_folder_id: str
) -> tuple[str, list[ProjectRecord], dict[str, RenderDeck]]:
    lock = load_holdout_lock(artifact_root)
    if not lock:
        raise RuntimeError("holdout lock missing; run sync --development-only and audit first")
    holdout_id = str(lock["anon_id"])
    records = sorted(
        development_candidates(data_root, drive_folder_id, holdout_id),
        key=lambda record: record.anon_id,
    )
    if any(record.anon_id == holdout_id for record in records):
        raise RuntimeError("holdout project reached vision inputs")
    decks: dict[str, RenderDeck] = {}
    for record in records:
        pdfs = [item.path for item in record.files if item.path.suffix.lower() == ".pdf"]
        found = find_design_deck(pdfs)
        if found is not None:
            decks[record.anon_id] = found[1]
    return holdout_id, records, decks


def pick_pilot(decks: dict[str, RenderDeck]) -> list[RenderImage]:
    """Five renders: one per labelled room kind, spread over decks, plus one unlabelled."""
    chosen: list[RenderImage] = []
    used: Counter[str] = Counter()
    for room in PILOT_ROOMS:
        options = [
            (used[anon], anon, render)
            for anon, deck in decks.items()
            for render in deck.renders
            if room in render.section_rooms and render not in chosen
        ]
        if options:
            _count, anon, render = min(options, key=lambda row: (row[0], row[1], row[2].page_index))
            used[anon] += 1
            chosen.append(render)
    unlabelled = [r for deck in decks.values() for r in deck.renders if r.section is None]
    if unlabelled:
        chosen.append(unlabelled[len(unlabelled) // 2])
    return chosen


def run_inference(
    *, data_root: Path, artifact_root: Path, drive_folder_id: str, pilot: bool
) -> dict[str, object]:
    _holdout, _records, decks = development_decks(
        data_root=data_root, artifact_root=artifact_root, drive_folder_id=drive_folder_id
    )
    if not decks:
        raise RuntimeError("no development design deck found")
    work = {"pilot": RenderDeck(page_count=0, renders=pick_pilot(decks))} if pilot else decks
    cache = ObservationCache(artifact_root)
    seconds: list[float] = []
    observations: list[RenderObservation] = []
    counts: Counter[str] = Counter()

    def _record(item: RenderObservation | None, cached: bool) -> None:
        counts["cached" if cached else ("ok" if item else "failed")] += 1
        if item is not None:
            observations.append(item)
            if not cached:
                seconds.append(item.seconds)

    with LocalVlmServer.from_env() as server:
        client = LocalVlmClient(server.url)
        for deck in work.values():
            observe_deck(deck, cache=cache, client=client, on_result=_record)
        runtime = {
            "load_seconds": server.load_seconds,
            "peak_memory_mb": server.peak_memory_mb(),
            "threads": server.threads,
        }
    payload = {
        "scope": "pilot" if pilot else "development",
        "model": MODEL_ID,
        "license": MODEL_LICENSE,
        "quantization": QUANTIZATION,
        "runtime": "llama.cpp, CPU, loopback only",
        "remote_api_called": False,
        "holdout_opened": False,
        "projects_with_decks": len(decks),
        "renders": sum(len(deck.renders) for deck in work.values()),
        "overlays_skipped": sum(deck.overlays_skipped for deck in work.values()),
        "inferred": counts["ok"],
        "from_cache": counts["cached"],
        "failed": counts["failed"],
        "seconds_per_image": _spread(seconds),
        "seconds_total": round(sum(seconds), 1),
        **runtime,
        "quality": feature_quality(observations),
    }
    _write_json(artifact_root, f"vision-{payload['scope']}.json", payload)
    return payload


def feature_quality(observations: list[RenderObservation]) -> dict[str, object]:
    """Scored against room dividers printed in the decks. Finishes have no image-level truth."""
    labelled = [item for item in observations if item.document_rooms]
    agree = [item for item in labelled if item.vision_room in item.document_rooms]
    confusion: Counter[str] = Counter(
        f"{'+'.join(item.document_rooms)} -> {item.vision_room}"
        for item in labelled
        if item.vision_room not in item.document_rooms
    )
    fixtures: dict[str, object] = {}
    for probe, room in FIXTURE_ROOMS.items():
        inside = [item.scores[probe] for item in labelled if room in item.document_rooms]
        outside = [item.scores[probe] for item in labelled if room not in item.document_rooms]
        if not inside or not outside:
            continue
        fixtures[probe] = {
            "expected_room": room,
            "views_in_room": len(inside),
            "views_elsewhere": len(outside),
            "auc": round(_auc(inside, outside), 3),
            "present_in_room": sum(value >= PRESENT for value in inside),
            "false_present_elsewhere": sum(value >= PRESENT for value in outside),
        }
    return {
        "labelled_views": len(labelled),
        "unlabelled_views": len(observations) - len(labelled),
        "room_correct": len(agree),
        "room_accuracy": round(len(agree) / len(labelled), 4) if labelled else None,
        "room_confusions": dict(confusion.most_common()),
        "fixtures_vs_room_label": fixtures,
        "probe_present_rate": {
            name: round(mean(item.scores[name] >= PRESENT for item in observations), 3)
            for name in PROBES
        }
        if observations
        else {},
        "finishes_verified_by_human": False,
    }


def semantic_evidence(
    deck: RenderDeck, artifact_root: Path, *, run_missing: bool
) -> VisionEvidence:
    cache = ObservationCache(artifact_root)
    missing = any(cache.get(render) is None for render in deck.renders)
    if missing and not run_missing:
        raise RuntimeError("semantic vision cache incomplete; run vision-semantic first")
    if missing:
        with LocalVlmServer.from_env() as server:
            found, failures = observe_deck(
                deck, cache=cache, client=LocalVlmClient(server.url)
            )
    else:
        found, failures = observe_deck(deck, cache=cache, client=None)
    if not found:
        raise RuntimeError("semantic vision produced no observation")
    return summarize_semantic(found, complete=failures == 0)


def run_comparison(
    *, data_root: Path, artifact_root: Path, drive_folder_id: str
) -> dict[str, object]:
    holdout_id, records, decks = development_decks(
        data_root=data_root, artifact_root=artifact_root, drive_folder_id=drive_folder_id
    )
    load_extra_synonyms(artifact_root / "external" / "extra_synonyms.json")
    semantic = {
        anon: semantic_evidence(deck, artifact_root, run_missing=False)
        for anon, deck in decks.items()
    }
    opencv = {anon: summarize_opencv(deck) for anon, deck in decks.items()}
    prices = load_price_map(artifact_root)
    folds: list[dict[str, object]] = []
    micro = {name: Counter() for name in COMPARED}
    retrieval: list[dict[str, object]] = []
    sensitivity: list[dict[str, object]] = []
    deliverables: list[PredictRun] = []
    for record in records:
        drawing, design, info = _inputs(record)
        actual = actual_rows(artifact_root, record.anon_id)
        actual_keys = {str(row["catalog_key"]) for row in actual}
        has_deck = record.anon_id in decks

        def _run(
            name: str,
            vision: VisionEvidence | None,
            tag: str,
            *,
            record: ProjectRecord = record,
            inputs: tuple = (drawing, design, info),
        ):
            return run_predict(
                artifact_root=artifact_root,
                drawing=inputs[0],
                design=inputs[1],
                info=inputs[2],
                exclude_anon_id=record.anon_id,
                holdout_anon_id=holdout_id,
                pipeline=name,
                run_id=f"lopo7d-{tag}-{record.anon_id[5:9]}",
                emit_excel=False,
                vision=vision,
            )

        fold: dict[str, object] = {"has_renders": has_deck}
        required: dict[str, set[str]] = {}
        for name in COMPARED:
            evidence = (opencv if name == B else semantic).get(record.anon_id)
            # Without renders there is no visual input, so every arm is the default hybrid.
            run = (
                _run(name, evidence, name)
                if has_deck and name != A
                else _run(A, None, name)
            )
            metrics = asdict(
                score_run(
                    run, actual, required_only=True, price_map=prices, anon_id=record.anon_id
                )
            )
            keys = {line.item_code for line in run.result.lines if line.inclusion == "required"}
            offered = {line.item_code for line in run.result.lines} - keys
            metrics["optional_hits"] = len(offered & actual_keys)
            fold[name] = metrics
            required[name] = keys
            micro[name].update(
                matched=len(keys & actual_keys), predicted=len(keys), actual=len(actual_keys)
            )
        folds.append({"anon_prefix": record.anon_id[:9], **fold})
        if not has_deck:
            continue
        evidence = semantic[record.anon_id]
        retrieval.append(
            _retrieval_row(
                artifact_root, record.anon_id, holdout_id, (info, drawing, design), evidence,
                actual_keys,
            )
        )
        other = next(semantic[key] for key in sorted(semantic) if key != record.anon_id)
        own_run = _run(C, evidence, "own")
        own_lines = _inclusions(own_run)
        swapped = _inclusions(_run(C, other, "swapped"))
        default_run = _run(A, None, "none")
        default = _inclusions(default_run)
        if not deliverables or FileRole.PDF_3D in record.roles:
            deliverables = [own_run, default_run]
        sensitivity.append(
            {
                "anon_prefix": record.anon_id[:9],
                "vs_no_vision": _changes(own_lines, default),
                "vs_other_project_vision": _changes(own_lines, swapped),
            }
        )
    with_renders = [fold for fold in folds if fold["has_renders"]]
    payload = {
        "holdout_sealed": True,
        "n_projects": len(folds),
        "n_projects_with_renders": len(with_renders),
        "strategies": {"A": A, "B": B, "C": C, "C_retrieval_ablation": C_RETRIEVAL},
        "macro_all": _extended_macro(folds),
        "macro_render_projects": _extended_macro(with_renders),
        "micro_all": {name: _micro(counts) for name, counts in micro.items()},
        "projects": folds,
        "retrieval": retrieval,
        "sensitivity": sensitivity,
        "headroom": family_headroom(artifact_root, holdout_id),
        "default_changed": False,
        "evidence": {
            anon[:9]: {
                "views": item.views,
                "present": {family: len(pages) for family, pages in item.present.items()},
                "not_seen": item.not_seen,
            }
            for anon, item in semantic.items()
        },
        "opencv_evidence": {
            anon[:9]: {family: len(pages) for family, pages in item.present.items()}
            for anon, item in opencv.items()
        },
    }
    _write_json(artifact_root, "comparison.json", payload)
    _write_report(artifact_root, payload, decks)
    # The default is written last so the unsuffixed workbook names stay the default strategy.
    for run in deliverables:
        write_prediction_workbooks(run.result, _directory(artifact_root))
    return payload


def family_headroom(artifact_root: Path, holdout_id: str) -> dict[str, object]:
    """Diagnostic only: best F1 if vision knew every project's visible families perfectly."""
    full = load_index(artifact_root, exclude_anon_id=None, holdout_anon_id=holdout_id)
    family_of = {item.catalog_key: item.family for item in full.items}
    visible = set(summarize_semantic([], complete=False).vocabulary)
    base: list[float] = []
    perfect: list[float] = []
    unreachable = total = 0
    for anon, actual in full.project_keys.items():
        index = load_index(artifact_root, exclude_anon_id=anon, holdout_anon_id=holdout_id)
        known = {item.catalog_key for item in index.items}
        frequent = {item.catalog_key for item in index.items if item.project_count >= 2}
        families = {family_of[key] for key in actual}
        kept = {
            key
            for key in frequent
            if family_of[key] in families or family_of[key] not in visible
        }
        base.append(_f1(frequent, actual))
        perfect.append(_f1(kept, actual))
        unreachable += len(actual - known)
        total += len(actual)
    return {
        "macro_f1_default": round(mean(base), 4),
        "macro_f1_perfect_family_vision": round(mean(perfect), 4),
        "actual_items": total,
        "actual_items_absent_from_every_other_project": unreachable,
        "uses_labels": "diagnostic upper bound, never a prediction input",
    }


def _retrieval_row(
    artifact_root: Path,
    anon_id: str,
    holdout_id: str,
    inputs: tuple,
    evidence: VisionEvidence,
    actual_keys: set[str],
) -> dict[str, object]:
    ctx = extract_inference(info=inputs[0], drawing=inputs[1], design=inputs[2])
    index = load_index(artifact_root, exclude_anon_id=anon_id, holdout_anon_id=holdout_id)
    text = nearest_projects(index, ctx.family_set(), k=3)
    vision = nearest_projects(index, ctx.family_set() | evidence.families(), k=3)
    ideal = sorted(
        (jaccard(actual_keys, keys) for keys in index.project_keys.values()), reverse=True
    )[:3]

    def _overlap(ids: list[str]) -> float:
        return round(mean(jaccard(actual_keys, index.project_keys[item]) for item in ids), 4)

    return {
        "anon_prefix": anon_id[:9],
        "neighbours_changed": len(set(text) - set(vision)),
        "item_overlap_text": _overlap(text),
        "item_overlap_text_and_vision": _overlap(vision),
        "item_overlap_best_possible": round(mean(ideal), 4),
    }


def _inclusions(run) -> dict[str, str]:
    return {line.item_code: line.inclusion for line in run.result.lines}


def _changes(left: dict[str, str], right: dict[str, str]) -> dict[str, int]:
    def _keys(rows: dict[str, str], wanted: bool) -> set[str]:
        return {key for key, value in rows.items() if (value == "required") is wanted}

    return {
        "required_changed": len(_keys(left, True) ^ _keys(right, True)),
        "candidates_changed": len(_keys(left, False) ^ _keys(right, False)),
    }


def _extended_macro(folds: list[dict[str, object]]) -> dict[str, object]:
    if not folds:
        return {}
    out = _macro(folds, COMPARED)
    for name in COMPARED:
        bucket = out[name]
        assert isinstance(bucket, dict)
        coverage = [fold[name]["quantity_coverage"] for fold in folds]  # type: ignore[index]
        bucket["quantity_coverage"] = round(mean(v for v in coverage if v is not None), 4)
        for field in ("optional_items", "optional_hits"):
            bucket[field] = round(mean(fold[name][field] for fold in folds), 2)  # type: ignore[index]
        bucket["arithmetic_ok"] = all(fold[name]["arithmetic_ok"] for fold in folds)  # type: ignore[index]
        units = {unit for fold in folds for unit in fold[name]["wape_by_unit"]}  # type: ignore[index]
        bucket["quantity_wape_by_unit"] = {
            unit: round(
                mean(
                    fold[name]["wape_by_unit"][unit]  # type: ignore[index]
                    for fold in folds
                    if unit in fold[name]["wape_by_unit"]  # type: ignore[index]
                ),
                4,
            )
            for unit in sorted(units)
        }
    return out


def _f1(predicted: set[str], actual: set[str]) -> float:
    return 2 * len(predicted & actual) / (len(predicted) + len(actual))


def _auc(positive: list[float], negative: list[float]) -> float:
    wins = sum((p > n) + 0.5 * (p == n) for p in positive for n in negative)
    return wins / (len(positive) * len(negative))


def _spread(values: list[float]) -> dict[str, float] | None:
    if not values:
        return None
    return {
        "mean": round(mean(values), 2),
        "median": round(median(values), 2),
        "min": min(values),
        "max": max(values),
    }


def _directory(artifact_root: Path) -> Path:
    directory = artifact_root / "mvp" / "phase7d"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _write_json(artifact_root: Path, name: str, payload: dict[str, object]) -> None:
    path = _directory(artifact_root) / name
    path.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n", encoding="utf-8"
    )
    os.chmod(path, 0o600)


def _write_report(
    artifact_root: Path, payload: dict[str, object], decks: dict[str, RenderDeck]
) -> Path:
    """Private workbook: metrics plus a per-render sheet for a human to confirm or reject."""
    book = Workbook()
    sheet = book.active
    sheet.title = "A-B-C"
    metrics = (
        "precision", "recall", "f1", "actual_only", "predicted_only", "optional_items",
        "optional_hits", "quantity_wape", "quantity_coverage", "comparable_cost_wape",
        "arithmetic_ok",
    )
    for title, key in (("All folds", "macro_all"), ("Render folds", "macro_render_projects")):
        sheet.append([title, *COMPARED])
        macro = payload[key]
        for metric in metrics:
            sheet.append([metric, *(macro[name][metric] for name in COMPARED)])  # type: ignore[index]
        sheet.append([])
    folds = book.create_sheet("Projects")
    folds.append(["project", "renders", "strategy", *metrics])
    for fold in payload["projects"]:  # type: ignore[union-attr]
        for name in COMPARED:
            row = {**fold[name], "optional_items": fold[name]["optional_items"]}
            folds.append(
                [fold["anon_prefix"], fold["has_renders"], name, *(row.get(m) for m in metrics)]
            )
    review = book.create_sheet("Render review")
    review.append(
        ["project", "pdf page", "deck divider", "model room", *PROBES, "reviewer verdict"]
    )
    cache = ObservationCache(artifact_root)
    for anon, deck in decks.items():
        for render in deck.renders:
            item = cache.get(render)
            if item is not None:
                review.append(
                    [
                        anon[:9], item.page_number, item.document_section, item.vision_room,
                        *(item.scores[name] for name in PROBES), None,
                    ]
                )
    path = _directory(artifact_root) / "DYAR_Vision_Comparison_7D.xlsx"
    book.save(path)
    os.chmod(path, 0o600)
    return path
