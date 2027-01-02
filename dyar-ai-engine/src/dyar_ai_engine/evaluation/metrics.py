"""Frozen metric definitions. Changing this file needs a new protocol version.

Two item views are always reported. `listed` counts every BOQ row, as the legacy metrics do.
`required` counts rows with a positive contracted quantity; a predicted item that the BOQ lists at
zero is an extra, and a row without a readable quantity is ignored on both sides.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from decimal import Decimal
from statistics import mean, median

from dyar_ai_engine.evaluation.identity import IdentityMap
from dyar_ai_engine.evaluation.targets import UNKNOWN_UNIT, ProjectTargets, unit_group
from dyar_ai_engine.mvp.types import PredictedLine, PredictionResult

HIGH_VALUE_SHARE = Decimal("0.80")
WITHIN = Decimal("0.20")
ZERO = Decimal("0")


@dataclass
class _Side:
    """One identity on one side: quantity and value per unit group."""

    quantity: dict[str, Decimal] = field(default_factory=dict)
    value: dict[str, Decimal | None] = field(default_factory=dict)

    def add(self, unit: str, quantity: Decimal, rate: Decimal | None) -> None:
        first = unit not in self.quantity
        self.quantity[unit] = self.quantity.get(unit, ZERO) + quantity
        line = None if rate is None else quantity * rate
        known = ZERO if first else self.value[unit]
        # One unpriced line makes the merged value unknown. It is never treated as free.
        self.value[unit] = None if line is None or known is None else known + line


def score_project(
    result: PredictionResult, targets: ProjectTargets, identity: IdentityMap
) -> dict[str, object]:
    required_lines = [line for line in result.lines if line.inclusion == "required"]
    offered_lines = [line for line in result.lines if line.inclusion != "required"]
    predicted = {identity.of(line.item_code) for line in required_lines}
    offered = {identity.of(line.item_code) for line in offered_lines} - predicted
    listed = {identity.of(item.key) for item in targets.items}
    required = {identity.of(item.key) for item in targets.items if item.status == "required"}
    unreadable = {
        identity.of(item.key)
        for item in targets.items
        if item.status in {"unknown", "unresolved"}
    } - required
    actual_side = _targets_side(targets, identity)
    predicted_side = _predicted_side(required_lines, identity)
    missing = required - predicted
    return {
        "listed": _counts(predicted, listed),
        "required": _counts(predicted - unreadable, required),
        "optional": {
            "offered": len(offered),
            "hits_listed": len(offered & listed),
            "hits_missing_required": len(offered & missing),
            "missing_required": len(missing),
        },
        "high_value": _high_value(actual_side, predicted),
        "quantity": _quantity(actual_side, predicted_side),
        "cost": _cost(actual_side, predicted_side, required, unreadable),
        "comparable_cost": _comparable_cost(targets, result, identity),
        "arithmetic": arithmetic(result),
        "n_target_identities": len(listed),
        "n_predicted_identities": len(predicted),
        "n_conflicting_versions": sum(item.versions_disagree for item in targets.items),
    }


def _targets_side(targets: ProjectTargets, identity: IdentityMap) -> dict[str, _Side]:
    out: dict[str, _Side] = {}
    for item in targets.items:
        if item.status == "required" and item.quantity is not None:
            out.setdefault(identity.of(item.key), _Side()).add(item.unit, item.quantity, item.rate)
    return out


def _predicted_side(lines: Iterable[PredictedLine], identity: IdentityMap) -> dict[str, _Side]:
    out: dict[str, _Side] = {}
    for line in lines:
        side = out.setdefault(identity.of(line.item_code), _Side())
        if line.quantity is not None:
            side.add(unit_group(line.unit), line.quantity, line.unit_rate)
    return out


def _counts(predicted: set[str], actual: set[str]) -> dict[str, object]:
    matched = len(predicted & actual)
    return prf(matched, len(predicted), len(actual))


def prf(matched: int, predicted: int, actual: int) -> dict[str, object]:
    precision = matched / predicted if predicted else 0.0
    recall = matched / actual if actual else 0.0
    return {
        "precision": precision,
        "recall": recall,
        "f1": 2 * matched / (predicted + actual) if predicted + actual else 0.0,
        "matched": matched,
        "predicted": predicted,
        "actual": actual,
        "extra": predicted - matched,
        "missing": actual - matched,
    }


def _high_value(actual: Mapping[str, _Side], predicted: set[str]) -> dict[str, object]:
    """The fewest required items that make up 80% of the priced BOQ value."""
    values = {key: _total(side) for key, side in actual.items()}
    priced = {key: value for key, value in values.items() if value is not None and value > 0}
    total = sum(priced.values(), ZERO)
    chosen: list[str] = []
    running = ZERO
    for key, value in sorted(priced.items(), key=lambda pair: (-pair[1], pair[0])):
        if running >= total * HIGH_VALUE_SHARE:
            break
        chosen.append(key)
        running += value
    missed = [key for key in chosen if key not in predicted]
    missed_value = sum((value for key, value in priced.items() if key not in predicted), ZERO)
    return {
        "items": len(chosen),
        "missing": len(missed),
        "missing_rate": _ratio(Decimal(len(missed)), Decimal(len(chosen))),
        "missing_value_share": _ratio(missed_value, total),
        "priced_required_items": len(priced),
    }


def _total(side: _Side) -> Decimal | None:
    parts = list(side.value.values())
    return None if not parts or any(part is None for part in parts) else sum(parts, ZERO)


def relative_error(predicted: Decimal, actual: Decimal) -> Decimal:
    """|p - a| / max(|p|, |a|). Zero is exact and one is the worst."""
    largest = max(abs(predicted), abs(actual))
    return ZERO if largest == 0 else min(abs(predicted - actual) / largest, Decimal("1"))


def _quantity(actual: Mapping[str, _Side], predicted: Mapping[str, _Side]) -> dict[str, object]:
    units: dict[str, dict[str, Decimal]] = {}
    matched_errors: list[Decimal] = []
    all_errors: list[Decimal] = []
    within = compared = mismatched = targets = 0
    for key, side in actual.items():
        guess = predicted.get(key)
        for unit, quantity in side.quantity.items():
            targets += 1
            bucket = units.setdefault(
                unit,
                {
                    name: ZERO
                    for name in ("targets", "compared", "abs", "actual", "all_actual")
                },
            )
            bucket["targets"] += 1
            bucket["all_actual"] += abs(quantity)
            comparable = guess is not None and unit != UNKNOWN_UNIT and unit in guess.quantity
            if not comparable:
                mismatched += int(guess is not None and bool(guess.quantity))
                all_errors.append(Decimal("1"))
                continue
            error = relative_error(guess.quantity[unit], quantity)
            compared += 1
            within += int(abs(guess.quantity[unit] - quantity) <= WITHIN * abs(quantity))
            matched_errors.append(error)
            all_errors.append(error)
            bucket["compared"] += 1
            bucket["abs"] += abs(guess.quantity[unit] - quantity)
            bucket["actual"] += abs(quantity)
    return {
        "targets": targets,
        "compared": compared,
        "coverage": compared / targets if targets else None,
        "matched_error": _mean(matched_errors),
        "all_target_error": _mean(all_errors),
        "within_20pct_of_all_targets": within / targets if targets else None,
        "incompatible_or_unknown_unit": mismatched,
        "units": {unit: {k: str(v) for k, v in bucket.items()} for unit, bucket in units.items()},
    }


def unit_table(rows: Iterable[Mapping[str, object]]) -> dict[str, dict[str, object]]:
    """Pools projects inside one unit group. Groups are never added together."""
    totals: dict[str, dict[str, Decimal]] = {}
    for row in rows:
        for unit, bucket in row["units"].items():  # type: ignore[attr-defined]
            into = totals.setdefault(unit, {})
            for name, value in bucket.items():
                into[name] = into.get(name, ZERO) + Decimal(value)
    return {
        unit: {
            "targets": int(bucket["targets"]),
            "compared": int(bucket["compared"]),
            "mae": _ratio(bucket["abs"], bucket["compared"]),
            "wape_matched": _ratio(bucket["abs"], bucket["actual"]),
            "wape_all_targets": _ratio(
                bucket["abs"] + bucket["all_actual"] - bucket["actual"], bucket["all_actual"]
            ),
        }
        for unit, bucket in sorted(totals.items())
    }


def _comparable_cost(
    targets: ProjectTargets, result: PredictionResult, identity: IdentityMap
) -> dict[str, object]:
    """Predicted quantity times the predicted rate, against quantity times the target rate.

    A missing predicted rate is left missing. The target rate is never substituted.
    """
    predicted = {
        identity.of(line.item_code): line
        for line in result.lines
        if line.inclusion == "required"
    }
    actual_total = ZERO
    abs_error = ZERO
    compared = 0
    missing_rate = 0
    for item in targets.items:
        if item.status != "required" or item.quantity is None or item.rate is None:
            continue
        actual = item.quantity * item.rate
        if actual <= 0:
            continue
        actual_total += actual
        line = predicted.get(identity.of(item.key))
        if line is None or line.quantity is None or line.unit_rate is None:
            missing_rate += int(line is not None and line.unit_rate is None)
            abs_error += actual
            continue
        compared += 1
        abs_error += abs(line.quantity * line.unit_rate - actual)
    return {
        "definition": "predicted_quantity_times_predicted_rate",
        "substitutes_actual_rate": False,
        "compared": compared,
        "missing_predicted_rate": missing_rate,
        "wape_all_targets": _ratio(abs_error, actual_total),
    }


def _cost(
    actual: Mapping[str, _Side],
    predicted: Mapping[str, _Side],
    required: set[str],
    unreadable: set[str],
) -> dict[str, object]:
    """Shares of the priced BOQ value only. Amounts are never returned."""
    priced = {
        (key, unit): value
        for key, side in actual.items()
        for unit, value in side.value.items()
        if value is not None and value > 0
    }
    total = sum(priced.values(), ZERO)
    errors: dict[tuple[str, str], Decimal] = {}
    item_errors: list[Decimal] = []
    for (key, unit), value in priced.items():
        guess = predicted.get(key)
        cost = guess.value.get(unit) if guess is not None and unit != UNKNOWN_UNIT else None
        if cost is not None:
            errors[(key, unit)] = abs(cost - value)
            item_errors.append(relative_error(cost, value))
    covered = sum((priced[key] for key in errors), ZERO)
    absolute = sum(errors.values(), ZERO)
    extra = [
        _total(side)
        for key, side in predicted.items()
        if key not in required and key not in unreadable
    ]
    complete = [total_ for side in predicted.values() if (total_ := _total(side)) is not None]
    return {
        "priced_targets": len(priced),
        "compared": len(errors),
        "value_coverage": _ratio(covered, total),
        "wape_compared": _ratio(absolute, covered),
        "wape_all_targets": _ratio(absolute + total - covered, total),
        "median_item_error": float(median(item_errors)) if item_errors else None,
        "largest_item_share_of_error": _ratio(max(errors.values(), default=ZERO), absolute),
        "extra_items_value_share": _ratio(sum((v for v in extra if v is not None), ZERO), total),
        "predicted_total_ratio": _ratio(sum(complete, ZERO), total),
        "pricing_coverage_of_prediction": len(complete) / len(predicted) if predicted else None,
    }


def arithmetic(result: PredictionResult) -> dict[str, object]:
    """Lines, categories and the project total must all follow from the required lines."""
    wrong = 0
    categories: dict[str, Decimal | None] = {}
    for line in result.lines:
        expected = None
        if line.quantity is not None and line.unit_rate is not None:
            expected = (line.quantity * line.unit_rate).quantize(Decimal("0.01"))
        wrong += int(line.line_total != expected)
        if line.inclusion != "required":
            continue
        known = categories.get(line.category, ZERO)
        categories[line.category] = (
            None if known is None or line.line_total is None else known + line.line_total
        )
    wrong_categories = sum(
        result.category_totals.get(name) != value for name, value in categories.items()
    )
    parts = [
        line.line_total
        for line in result.lines
        if line.inclusion == "required" and line.line_total is not None
    ]
    total_ok = result.project_total == (sum(parts, ZERO) if parts else None)
    return {
        "ok": wrong == 0 and wrong_categories == 0 and total_ok,
        "wrong_lines": wrong,
        "wrong_categories": wrong_categories,
        "project_total_ok": total_ok,
        "checked_lines": len(result.lines),
    }


def aggregate(projects: Mapping[str, Mapping[str, object]]) -> dict[str, object]:
    rows = list(projects.values())
    out: dict[str, object] = {"n_projects": len(rows)}
    for view in ("listed", "required"):
        pooled = [
            sum(row[view][name] for row in rows)
            for name in ("matched", "predicted", "actual")
        ]
        out[view] = {
            "macro": {
                name: mean(row[view][name] for row in rows)
                for name in ("precision", "recall", "f1", "missing", "extra")
            },
            "micro": prf(*pooled),
            "worst_f1": _worst(projects, view, "f1", lowest=True),
        }
    offered = sum(row["optional"]["offered"] for row in rows)
    missing = sum(row["optional"]["missing_required"] for row in rows)
    found = sum(row["optional"]["hits_missing_required"] for row in rows)
    out["optional"] = {
        "offered": offered,
        "hit_rate_required": found / offered if offered else None,
        "hit_rate_listed": sum(r["optional"]["hits_listed"] for r in rows) / offered
        if offered
        else None,
        "coverage_of_missing_required": found / missing if missing else None,
    }
    out["high_value"] = {
        "items": sum(row["high_value"]["items"] for row in rows),
        "missing": sum(row["high_value"]["missing"] for row in rows),
        "missing_rate": _macro(rows, "high_value", "missing_rate"),
        "missing_value_share": _macro(rows, "high_value", "missing_value_share"),
    }
    names = ("coverage", "matched_error", "all_target_error", "within_20pct_of_all_targets")
    out["quantity"] = {
        **{name: _macro(rows, "quantity", name) for name in names},
        "worst_all_target_error": _worst(projects, "quantity", "all_target_error", lowest=False),
        "by_unit": unit_table(row["quantity"] for row in rows),
    }
    names = (
        "value_coverage",
        "wape_compared",
        "wape_all_targets",
        "median_item_error",
        "extra_items_value_share",
        "pricing_coverage_of_prediction",
    )
    out["cost"] = {
        **{name: _macro(rows, "cost", name) for name in names},
        "median_wape_compared": _median(rows, "cost", "wape_compared"),
        "worst_wape_compared": _worst(projects, "cost", "wape_compared", lowest=False),
    }
    out["arithmetic_ok"] = all(row["arithmetic"]["ok"] for row in rows)
    comparable = [
        row["comparable_cost"]["wape_all_targets"]
        for row in rows
        if row.get("comparable_cost") and row["comparable_cost"]["wape_all_targets"] is not None
    ]
    out["comparable_cost"] = {
        "definition": "predicted_quantity_times_predicted_rate",
        "substitutes_actual_rate": False,
        "wape_all_targets": mean(comparable) if comparable else None,
    }
    return out


def _values(rows: list, section: str, name: str) -> list[float]:
    return [row[section][name] for row in rows if row[section][name] is not None]


def _macro(rows: list, section: str, name: str) -> float | None:
    values = _values(rows, section, name)
    return mean(values) if values else None


def _median(rows: list, section: str, name: str) -> float | None:
    values = _values(rows, section, name)
    return median(values) if values else None


def _worst(projects: Mapping, section: str, name: str, *, lowest: bool) -> dict[str, object] | None:
    found = [
        (row[section][name], project)
        for project, row in projects.items()
        if row[section][name] is not None
    ]
    if not found:
        return None
    value, project = min(found) if lowest else max(found)
    return {"project": project, "value": value}


def _ratio(part: Decimal, whole: Decimal) -> float | None:
    return float(part / whole) if whole else None


def _mean(values: list[Decimal]) -> float | None:
    return float(sum(values, ZERO) / len(values)) if values else None
