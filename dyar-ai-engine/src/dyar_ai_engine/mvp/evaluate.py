"""Project-level out-of-fold evaluation on development projects. Holdout sealed."""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, field
from decimal import Decimal
from pathlib import Path

import pandas as pd

from dyar_ai_engine.audit.roles import FileRole
from dyar_ai_engine.etl.versions import etl_root, resolve_etl_version
from dyar_ai_engine.mvp.development import collect_development_projects, require_holdout_id
from dyar_ai_engine.mvp.excel_out import write_baseline_vs_v2, write_comparison
from dyar_ai_engine.mvp.predict import PredictRun, run_predict

STRATEGIES = ("v1", "v1sel_v2qty", "v2", "v3")


@dataclass
class ProjectMetrics:
    anon_id: str
    pipeline: str
    predicted_items: int
    required_items: int
    optional_items: int
    actual_items: int
    matched: int
    predicted_only: int
    actual_only: int
    precision: float
    recall: float
    f1: float
    optional_coverage: float
    quantity_abs_errors: int
    quantity_mae: float | None
    quantity_wape: float | None
    wape_by_unit: dict[str, float] = field(default_factory=dict)
    unresolved: int = 0
    arithmetic_ok: bool = True
    layout_knowledge_leak: bool = True
    comparable_cost_wape: float | None = None
    quantity_coverage: float | None = None


def development_candidates(data_root: Path, drive_folder_id: str, holdout_id: str | None):
    records = collect_development_projects(data_root, drive_folder_id, holdout_id)
    return [
        rec
        for rec in records
        if rec.anon_id != holdout_id
        and FileRole.PDF_2D in rec.roles
        and FileRole.XLSX_CERTIFICATE in rec.roles
    ] or [rec for rec in records if rec.anon_id != holdout_id]


def score_run(
    run: PredictRun,
    actual: list[dict[str, object]],
    *,
    required_only: bool,
    price_map: dict[tuple[str, str], Decimal] | None = None,
    anon_id: str = "",
) -> ProjectMetrics:
    required = [
        line
        for line in run.result.lines
        if run.result.pipeline in {"baseline", "v1"} or line.inclusion == "required"
    ]
    optional = [line for line in run.result.lines if line.inclusion in {"optional", "confirm"}]
    lines = required if required_only else list(run.result.lines)
    predicted = {line.item_code for line in lines}
    actual_keys = {str(row["catalog_key"]) for row in actual}
    matched = predicted & actual_keys
    optional_hit = {line.item_code for line in optional} & actual_keys
    precision = (len(matched) / len(predicted)) if predicted else 0.0
    recall = (len(matched) / len(actual_keys)) if actual_keys else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    optional_cov = (len(optional_hit) / len(actual_keys)) if actual_keys else 0.0
    actual_qty = {}
    for row in actual:
        if str(row.get("quantity.presence")) != "present":
            continue
        if row.get("quantity.value") in (None, ""):
            continue
        unit = str(row.get("unit") or "unknown")
        actual_qty[str(row["catalog_key"])] = (Decimal(str(row["quantity.value"])), unit)
    abs_errors = 0
    abs_sum = Decimal("0")
    actual_sum = Decimal("0")
    n_cmp = 0
    unit_abs: dict[str, Decimal] = defaultdict(lambda: Decimal("0"))
    unit_act: dict[str, Decimal] = defaultdict(lambda: Decimal("0"))
    for line in lines:
        if line.item_code not in actual_qty or line.quantity is None:
            continue
        other, unit = actual_qty[line.item_code]
        unit = line.unit or unit
        delta = abs(line.quantity - other)
        if delta != 0:
            abs_errors += 1
        abs_sum += delta
        actual_sum += abs(other)
        n_cmp += 1
        unit_abs[unit] += delta
        unit_act[unit] += abs(other)
    mae = float(abs_sum / n_cmp) if n_cmp else None
    wape = float(abs_sum / actual_sum) if actual_sum else None
    wape_by_unit = {
        unit: float(unit_abs[unit] / unit_act[unit])
        for unit in unit_act
        if unit_act[unit]
    }
    cost_abs = Decimal("0")
    cost_act = Decimal("0")
    if price_map and anon_id:
        for line in lines:
            rate = price_map.get((anon_id, line.item_code))
            if line.item_code not in actual_qty or line.quantity is None or rate is None:
                continue
            other, _unit = actual_qty[line.item_code]
            cost_abs += abs((line.quantity * (line.unit_rate or rate)) - (other * rate))
            cost_act += abs(other * rate)
    cost_wape = float(cost_abs / cost_act) if cost_act else None
    return ProjectMetrics(
        anon_id=run.result.target_anon_id or "",
        pipeline=run.result.pipeline,
        predicted_items=len(predicted),
        required_items=len(required),
        optional_items=len(optional),
        actual_items=len(actual_keys),
        matched=len(matched),
        predicted_only=len(predicted - actual_keys),
        actual_only=len(actual_keys - predicted),
        precision=round(precision, 4),
        recall=round(recall, 4),
        f1=round(f1, 4),
        optional_coverage=round(optional_cov, 4),
        quantity_abs_errors=abs_errors,
        quantity_mae=mae,
        quantity_wape=wape,
        wape_by_unit={k: round(v, 4) for k, v in wape_by_unit.items()},
        unresolved=sum(1 for line in lines if line.review_status == "unresolved"),
        comparable_cost_wape=cost_wape,
        quantity_coverage=round(n_cmp / len(actual_qty), 4) if actual_qty else None,
        arithmetic_ok=all(
            line.line_total is None
            or (
                line.quantity is not None
                and line.unit_rate is not None
                and (line.quantity * line.unit_rate).quantize(Decimal("0.01")) == line.line_total
            )
            for line in run.result.lines
        ),
    )


def actual_rows(
    artifact_root: Path, anon_id: str, etl_version: str | None = None
) -> list[dict[str, object]]:
    """Legacy reference rows: every listed catalog key, including blank or zero lines.

    This scorer is not a learning target. Prediction reads historical contracted
    quantities through `load_index`. Training does not call this function. The
    official harness scores the frozen `contracted` rule and reports these legacy
    metrics beside it. The metric definition here is left unchanged.
    """
    path = etl_root(artifact_root, etl_version) / "contracted_quantities.parquet"
    frame = pd.read_parquet(path)
    frame = frame[frame["anon_id"] == anon_id]
    return frame.to_dict("records")


def load_price_map(
    artifact_root: Path, etl_version: str | None = None
) -> dict[tuple[str, str], Decimal]:
    price_path = etl_root(artifact_root, etl_version) / "price_history.parquet"
    price_map: dict[tuple[str, str], Decimal] = {}
    if price_path.is_file():
        prices = pd.read_parquet(price_path)
        for row in prices.to_dict("records"):
            if str(row.get("amount.presence")) != "present":
                continue
            if row.get("amount.value") in (None, ""):
                continue
            key = (str(row["anon_id"]), str(row["catalog_key"]))
            price_map[key] = Decimal(str(row["amount.value"]))
    return price_map


def _inputs(target):
    drawing = next((item.path for item in target.files if item.role is FileRole.PDF_2D), None)
    design = next((item.path for item in target.files if item.role is FileRole.PDF_3D), None)
    info = next((item.path for item in target.files if item.role is FileRole.PROJECT_INFO), None)
    return drawing, design, info


def run_lopo(
    *,
    data_root: Path,
    artifact_root: Path,
    drive_folder_id: str,
    strategies: tuple[str, ...] = STRATEGIES,
    etl_version: str | None = None,
) -> dict[str, object]:
    holdout_id = require_holdout_id(artifact_root)
    candidates = development_candidates(data_root, drive_folder_id, holdout_id)
    if not candidates:
        raise RuntimeError("no development project available")
    etl_version = resolve_etl_version(etl_version)
    price_map = load_price_map(artifact_root, etl_version)
    rows: list[dict[str, object]] = []
    micro = {name: Counter() for name in strategies}
    fn_families: Counter[str] = Counter()
    fp_families: Counter[str] = Counter()
    first_v3: PredictRun | None = None
    first_v1: PredictRun | None = None
    first_actual: list[dict[str, object]] | None = None
    worst_v3: ProjectMetrics | None = None
    expensive: list[dict[str, object]] = []
    for target in sorted(candidates, key=lambda rec: rec.anon_id):
        drawing, design, info = _inputs(target)
        if drawing is None and design is None and info is None:
            continue
        actual = actual_rows(artifact_root, target.anon_id, etl_version)
        actual_keys = {str(row["catalog_key"]) for row in actual}
        family_of = {
            str(row["catalog_key"]): str(row.get("family") or row["catalog_key"].split("|")[0])
            for row in actual
        }
        fold: dict[str, object] = {}
        for name in strategies:
            run = run_predict(
                artifact_root=artifact_root,
                drawing=drawing,
                design=design,
                info=info,
                exclude_anon_id=target.anon_id,
                holdout_anon_id=holdout_id,
                pipeline=name,
                run_id=f"lopo-{name}-{target.anon_id[:8]}",
                emit_excel=name == "v3" and first_v3 is None,
                etl_version=etl_version,
            )
            metrics = score_run(
                run,
                actual,
                required_only=True,
                price_map=price_map,
                anon_id=target.anon_id,
            )
            fold[name] = asdict(metrics)
            pred = {
                line.item_code
                for line in run.result.lines
                if name in {"v1", "baseline"} or line.inclusion == "required"
            }
            micro[name]["matched"] += len(pred & actual_keys)
            micro[name]["predicted"] += len(pred)
            micro[name]["actual"] += len(actual_keys)
            if name == "v3":
                for key in actual_keys - pred:
                    fn_families[family_of.get(key, key.split("|")[0])] += 1
                    row = next((item for item in actual if str(item["catalog_key"]) == key), None)
                    if row is None:
                        continue
                    qty = row.get("quantity.value")
                    rate = price_map.get((target.anon_id, key))
                    if str(row.get("quantity.presence")) != "present" or qty in (None, ""):
                        continue
                    if rate is None:
                        continue
                    value = Decimal(str(qty)) * rate
                    expensive.append(
                        {
                            "anon_prefix": target.anon_id[:8],
                            "catalog_key": key,
                            "family": family_of.get(key, ""),
                            "line_value": str(value),
                        }
                    )
                for key in pred - actual_keys:
                    fp_families[key.split("|")[0]] += 1
                if worst_v3 is None or metrics.f1 < worst_v3.f1:
                    worst_v3 = metrics
                if first_v3 is None:
                    first_v3 = run
                    first_actual = actual
            if name == "v1" and first_v1 is None:
                first_v1 = run
        rows.append(fold)
    if first_v3 is None or first_v1 is None or first_actual is None:
        raise RuntimeError("no evaluable development project")
    comparison_dir = artifact_root / "mvp" / "phase7c"
    comparison_dir.mkdir(parents=True, exist_ok=True)
    write_baseline_vs_v2(first_v1.result, first_v3.result, first_actual, comparison_dir)
    write_comparison(first_v3.result, first_actual, comparison_dir)
    write_prediction_copies(first_v3, comparison_dir)
    payload = {
        "holdout_sealed": True,
        "etl_version": etl_version,
        "expensive_missing_v3": _rank_expensive(expensive),
        "n_projects": len(rows),
        "strategies": list(strategies),
        "projects": rows,
        "macro": _macro(rows, strategies),
        "micro": {name: _micro(counts) for name, counts in micro.items()},
        "v3_fn_families": dict(fn_families.most_common(20)),
        "v3_fp_families": dict(fp_families.most_common(20)),
        "worst_v3": asdict(worst_v3) if worst_v3 else None,
        "layout_knowledge_leak": True,
        "layout_knowledge_note": (
            "Parsers and taxonomy were developed on all eight development projects. "
            "Each fold excludes the target certificate from retrieval. "
            "This is not independent final-holdout evidence."
        ),
        "arithmetic_ok": all(
            bool(fold[name]["arithmetic_ok"])  # type: ignore[index]
            for fold in rows
            for name in strategies
        ),
    }
    (comparison_dir / "lopo.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False, default=str) + "\n",
        encoding="utf-8",
    )
    return payload


def write_prediction_copies(run: PredictRun, directory: Path) -> None:
    from dyar_ai_engine.mvp.excel_out import write_prediction_workbooks

    write_prediction_workbooks(run.result, directory)


def _rank_expensive(rows: list[dict[str, object]]) -> dict[str, object]:
    ranked = sorted(rows, key=lambda item: Decimal(str(item["line_value"])), reverse=True)
    return {
        "count_with_valuation": len(ranked),
        "top": ranked[:15],
        "note": (
            "Valuation uses actual certificate qty×rate when both independently present. "
            "Missing items without rates are omitted."
        ),
    }


def _micro(counts: Counter) -> dict[str, float]:
    matched = counts["matched"]
    predicted = counts["predicted"]
    actual = counts["actual"]
    precision = matched / predicted if predicted else 0.0
    recall = matched / actual if actual else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "matched": matched,
        "predicted": predicted,
        "actual": actual,
    }


def _macro(rows: list[dict[str, object]], strategies: tuple[str, ...]) -> dict[str, object]:
    fields = (
        "precision",
        "recall",
        "f1",
        "predicted_only",
        "actual_only",
        "optional_coverage",
    )
    out: dict[str, object] = {}
    for name in strategies:
        bucket = {}
        for metric in fields:
            values = [float(row[name][metric]) for row in rows]  # type: ignore[index]
            bucket[metric] = round(sum(values) / len(values), 4) if values else 0.0
        wapes = [
            row[name]["quantity_wape"]
            for row in rows
            if row[name]["quantity_wape"] is not None  # type: ignore[index]
        ]
        if wapes:
            bucket["quantity_wape"] = round(sum(float(v) for v in wapes) / len(wapes), 4)
        else:
            bucket["quantity_wape"] = None
        costs = [
            row[name].get("comparable_cost_wape")
            for row in rows
            if row[name].get("comparable_cost_wape") is not None
        ]
        if costs:
            bucket["comparable_cost_wape"] = round(sum(float(v) for v in costs) / len(costs), 4)
        else:
            bucket["comparable_cost_wape"] = None
        out[name] = bucket
    return out
