from dyar_ai_engine.constants import RETRY_ATTEMPTS
from dyar_ai_engine.drive.errors import DrivePermissionDeniedError
from dyar_ai_engine.drive.retry import backoff_delays, with_backoff


class _Flaky:
    def __init__(self, fail_times: int, status: int = 503) -> None:
        self.fail_times = fail_times
        self.calls = 0
        self.status = status

    def __call__(self) -> str:
        self.calls += 1
        if self.calls <= self.fail_times:
            exc = OSError("temporary")
            exc.status = self.status  # type: ignore[attr-defined]
            raise exc
        return "ok"


def test_backoff_is_bounded() -> None:
    delays = backoff_delays()
    assert len(delays) == RETRY_ATTEMPTS - 1
    assert delays[-1] <= 8.0
    assert delays[0] == 0.5


def test_retries_then_succeeds() -> None:
    sleeps: list[float] = []
    result = with_backoff(_Flaky(2), sleep=sleeps.append)
    assert result == "ok"
    assert len(sleeps) == 2


def test_does_not_retry_permission_denied() -> None:
    def boom() -> None:
        raise DrivePermissionDeniedError("nope")

    try:
        with_backoff(boom, sleep=lambda _d: None)
    except DrivePermissionDeniedError:
        return
    raise AssertionError("403 must not be retried or swallowed")
