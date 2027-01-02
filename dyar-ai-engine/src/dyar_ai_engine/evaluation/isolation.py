"""Run a function in a process that can read only what it was given."""

from __future__ import annotations

import json
import os
import pickle
import subprocess
import sys
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from dyar_ai_engine.evaluation.errors import LeakageError, StrategyFailedError

_HERE = Path(__file__).resolve().parent
_SYSTEM_PATHS = ("/usr", "/lib", "/lib64", "/bin", "/etc", "/proc", "/sys", "/dev")
# Credentials and the real roots never reach the child.
_KEPT_ENV = ("PATH", "HOME", "LANG", "LC_ALL", "TZ", "PYTHONHASHSEED", "OMP_NUM_THREADS")


@dataclass(frozen=True)
class IsolatedRun:
    value: object
    seconds: float
    peak_memory_mb: int | None
    isolation: str


def run_isolated(
    function: Callable[..., object],
    args: tuple,
    *,
    read: list[Path],
    write: list[Path],
    forbidden: list[Path],
    env: dict[str, str] | None = None,
) -> IsolatedRun:
    """`function` and `args` must be picklable, and the function importable by name."""
    withheld = [Path(item).resolve() for item in forbidden]
    import_paths = [
        str(path)
        for path in (Path(item or os.getcwd()).resolve() for item in sys.path)
        if not _covers(path, withheld)
    ]
    runtime = [Path(item) for item in (*_SYSTEM_PATHS, sys.prefix, sys.base_prefix, *import_paths)]
    _refuse_overlap(runtime, forbidden)
    with tempfile.TemporaryDirectory(prefix="dyar-eval-") as scratch:
        work = Path(scratch).resolve()
        (work / "call.pickle").write_bytes(pickle.dumps((function, args)))
        spec = {
            "work": str(work),
            "landlock": str(_HERE / "landlock.py"),
            "sys_path": import_paths,
            "read": [str(Path(item).resolve()) for item in (*runtime, *read)],
            "write": [str(Path(item).resolve()) for item in (*write, work)] + ["/dev/null"],
            "forbidden": [str(Path(item).resolve()) for item in forbidden],
        }
        (work / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
        child_env = {name: os.environ[name] for name in _KEPT_ENV if name in os.environ}
        child_env.update(env or {}, TMPDIR=str(work), PYTHONDONTWRITEBYTECODE="1")
        done = subprocess.run(
            [sys.executable, str(_HERE / "child.py"), str(work / "spec.json")],
            cwd=work,
            env=child_env,
            check=False,
            capture_output=True,
            text=True,
        )
        violations = work / "violations.jsonl"
        if violations.is_file():
            count = len(violations.read_text(encoding="utf-8").splitlines())
            raise LeakageError(f"the strategy tried to read withheld files ({count} attempts)")
        outcome_path = work / "outcome.json"
        if not outcome_path.is_file():
            raise StrategyFailedError(f"isolated process died: {done.stderr[-2000:]}")
        outcome = json.loads(outcome_path.read_text(encoding="utf-8"))
        if not outcome["ok"]:
            raise StrategyFailedError(f"{outcome['error']}\n{outcome['trace']}")
        return IsolatedRun(
            value=pickle.loads((work / "value.pickle").read_bytes()),
            seconds=outcome["seconds"],
            peak_memory_mb=outcome["peak_memory_mb"],
            isolation=outcome["isolation"],
        )


def _covers(root: Path, withheld: list[Path]) -> bool:
    return any(target == root or root in target.parents for target in withheld)


def _refuse_overlap(allowed: list[Path], forbidden: list[Path]) -> None:
    withheld = [item.resolve() for item in forbidden]
    for root in allowed:
        if _covers(root.resolve(), withheld):
            raise LeakageError("a withheld folder lies inside a path every process may read")
