"""Bounded exponential backoff. Does not retry permission or validation errors."""

from __future__ import annotations

import random
import time
from collections.abc import Callable

from dyar_ai_engine.constants import (
    RETRY_ATTEMPTS,
    RETRY_BASE_DELAY_SECONDS,
    RETRY_MAX_DELAY_SECONDS,
)
from dyar_ai_engine.drive.errors import DrivePermissionDeniedError, DriveValidationError

_RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})


def retryable_http_status(status: int | None) -> bool:
    return status in _RETRYABLE_STATUS


def backoff_delays(
    attempts: int = RETRY_ATTEMPTS,
    *,
    base: float = RETRY_BASE_DELAY_SECONDS,
    cap: float = RETRY_MAX_DELAY_SECONDS,
) -> tuple[float, ...]:
    """Sleep delays between attempts (length attempts-1). Jitter applied at call time."""
    delays: list[float] = []
    delay = base
    for _ in range(max(0, attempts - 1)):
        delays.append(min(delay, cap))
        delay *= 2
    return tuple(delays)


def with_backoff[T](
    operation: Callable[[], T],
    *,
    attempts: int = RETRY_ATTEMPTS,
    sleep: Callable[[float], None] = time.sleep,
    rng: random.Random | None = None,
    is_retryable: Callable[[BaseException], bool] | None = None,
) -> T:
    checker = is_retryable or default_is_retryable
    delays = backoff_delays(attempts)
    last_error: BaseException | None = None
    for index in range(attempts):
        try:
            return operation()
        except BaseException as exc:
            if isinstance(exc, (DrivePermissionDeniedError, DriveValidationError)):
                raise
            if not checker(exc) or index >= attempts - 1:
                raise
            last_error = exc
            jitter = (rng or random).random() * 0.2
            sleep(delays[index] + jitter)
    assert last_error is not None
    raise last_error


def default_is_retryable(exc: BaseException) -> bool:
    if isinstance(exc, (DrivePermissionDeniedError, DriveValidationError)):
        return False
    status = getattr(exc, "status", None)
    if isinstance(status, int):
        return retryable_http_status(status)
    resp = getattr(exc, "resp", None)
    resp_status = getattr(resp, "status", None) if resp is not None else None
    if isinstance(resp_status, int):
        return retryable_http_status(resp_status)
    if isinstance(exc, (TimeoutError, ConnectionError, OSError)):
        return True
    name = type(exc).__name__
    return name in {"HttpError", "TransportError", "ServerError", "Timeout"}
