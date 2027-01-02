"""Paired fold comparisons. Intervals are too narrow: the folds share training projects."""

from __future__ import annotations

import math
import random
from collections.abc import Mapping, Sequence
from statistics import mean, stdev

from dyar_ai_engine.evaluation.errors import IncomparableResultsError
from dyar_ai_engine.evaluation.protocol import (
    BOOTSTRAP_DRAWS,
    BOOTSTRAP_SEED,
    LISTED_F1_TOLERANCE,
    MAX_REGRESSION,
    MIN_GAIN,
    SIGNIFICANCE,
)

# Two-sided 95% Student t critical values for small fold counts.
_T95 = {1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306}


def require_comparable(left: Mapping[str, object], right: Mapping[str, object]) -> None:
    for key in ("target_fingerprint", "identity_fingerprint", "projects", "protocol_hash"):
        if left.get(key) != right.get(key):
            raise IncomparableResultsError(f"results differ in {key}")


def paired_differences(
    candidate: Mapping[str, float], baseline: Mapping[str, float]
) -> dict[str, float]:
    if set(candidate) != set(baseline):
        raise IncomparableResultsError("paired comparison needs the same projects")
    return {project: candidate[project] - baseline[project] for project in sorted(candidate)}


def summarize_paired(
    differences: Mapping[str, float], *, higher_is_better: bool
) -> dict[str, object]:
    values = [differences[key] for key in sorted(differences)]
    n = len(values)
    if n == 0:
        raise IncomparableResultsError("no paired folds to compare")
    signed = values if higher_is_better else [-value for value in values]
    wins = sum(value > 0 for value in signed)
    losses = sum(value < 0 for value in signed)
    average = mean(values)
    spread = stdev(values) if n > 1 else 0.0
    half = (_T95.get(n - 1, 1.96) * spread / math.sqrt(n)) if n > 1 else 0.0
    return {
        "n": n,
        "mean": average,
        "wins": wins,
        "ties": n - wins - losses,
        "losses": losses,
        "t_low": average - half,
        "t_high": average + half,
        "sign_flip_p_one_sided": _sign_flip(signed),
        "bootstrap": _bootstrap(values),
        "note": "folds share training projects, so the interval is too narrow",
    }


def holm(p_values: Sequence[float]) -> list[float]:
    order = sorted(range(len(p_values)), key=lambda index: p_values[index])
    adjusted = [0.0] * len(p_values)
    running = 0.0
    for rank, index in enumerate(order):
        running = max(running, min(1.0, (len(p_values) - rank) * p_values[index]))
        adjusted[index] = running
    return adjusted


def promotion_decision(
    *,
    primary: Mapping[str, object],
    listed_f1_delta: float,
    worst_project_delta: float,
    quantity_error_delta: float,
    coverage_delta: float,
    high_value_delta: float,
    arithmetic_ok: bool,
    higher_is_better: bool,
    holm_p: float,
) -> dict[str, object]:
    gain = float(primary["mean"])
    if not higher_is_better:
        gain = -gain
    guards = {
        "listed_f1": listed_f1_delta >= -LISTED_F1_TOLERANCE,
        "worst_project": worst_project_delta >= -MAX_REGRESSION
        if higher_is_better
        else worst_project_delta <= MAX_REGRESSION,
        "all_target_quantity": quantity_error_delta <= MAX_REGRESSION,
        "coverage": coverage_delta >= -MAX_REGRESSION,
        "high_value_missing": high_value_delta <= MAX_REGRESSION,
        "arithmetic": arithmetic_ok,
    }
    promoted = gain >= MIN_GAIN and holm_p <= SIGNIFICANCE and all(guards.values())
    return {"promoted": promoted, "gain": gain, "holm_p": holm_p, "guards": guards}


def _sign_flip(signed: Sequence[float]) -> float:
    observed = mean(signed)
    n = len(signed)
    extreme = 0
    total = 1 << n
    for mask in range(total):
        flipped = [value if mask & (1 << i) else -value for i, value in enumerate(signed)]
        extreme += int(mean(flipped) >= observed - 1e-15)
    return extreme / total


def _bootstrap(values: Sequence[float]) -> dict[str, float]:
    rng = random.Random(BOOTSTRAP_SEED)
    n = len(values)
    draws = []
    for _ in range(BOOTSTRAP_DRAWS):
        sample = [values[rng.randrange(n)] for _ in range(n)]
        draws.append(mean(sample))
    draws.sort()
    return {
        "low": draws[int(0.025 * BOOTSTRAP_DRAWS)],
        "high": draws[int(0.975 * BOOTSTRAP_DRAWS) - 1],
    }
