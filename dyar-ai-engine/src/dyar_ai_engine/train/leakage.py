"""Refuse executed qty, payments, final cost, and future prices as model inputs."""

from __future__ import annotations

from collections.abc import Iterable

from dyar_ai_engine.train.errors import LeakageError
from dyar_ai_engine.train.types import ALLOWED_FEATURES, FORBIDDEN_FEATURES

_FORBIDDEN_FRAGMENTS = (
    "executed",
    "actual_pay",
    "payment",
    "final_cost",
    "final_value",
    "future_price",
    "future_rate",
)


def assert_allowed_features(names: Iterable[str]) -> None:
    seen = list(names)
    unknown = [name for name in seen if name not in ALLOWED_FEATURES]
    if unknown:
        raise LeakageError(f"feature names not on the inference-time allowlist: {unknown}")
    leaked = [name for name in seen if name in FORBIDDEN_FEATURES]
    if leaked:
        raise LeakageError(f"forbidden label/target columns used as features: {leaked}")
    for name in seen:
        lowered = name.lower()
        if any(frag in lowered for frag in _FORBIDDEN_FRAGMENTS):
            raise LeakageError(f"feature {name!r} looks like a forbidden target")
