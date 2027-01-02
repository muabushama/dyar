"""Entry point of an isolated process. Restrict first, import the strategy afterwards.

Run as a file path, not with -m, so nothing from the package is imported before the restriction.
"""

import json
import os
import sys
import traceback
from pathlib import Path


def _install_hook(forbidden: list[str], allowed: list[str], log: Path) -> None:
    """Records every refused Python-level access, so a swallowed exception still fails the run."""
    roots = [os.path.realpath(item) for item in forbidden]
    permitted = [os.path.realpath(item) for item in allowed]
    busy = False

    def _under(path: str, root: str) -> bool:
        return path == root or path.startswith(root.rstrip(os.sep) + os.sep)

    def hook(event: str, args: tuple) -> None:
        nonlocal busy
        if busy or event not in {"open", "os.listdir", "os.scandir"} or not args:
            return
        raw = args[0]
        if not isinstance(raw, (str, bytes, os.PathLike)):
            return
        busy = True
        try:
            path = os.path.realpath(os.fsdecode(raw))
            if not any(_under(path, root) for root in roots):
                return
            if any(_under(path, item) for item in permitted):
                return
            with log.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps({"event": event, "path": path}) + "\n")
        finally:
            busy = False
        raise PermissionError("evaluation isolation: this path is withheld from the strategy")

    sys.addaudithook(hook)


def main(spec_path: str) -> int:
    spec = json.loads(Path(spec_path).read_text(encoding="utf-8"))
    work = Path(spec["work"])
    sys.path[:] = spec["sys_path"]
    import importlib.util

    source = importlib.util.spec_from_file_location("_dyar_landlock", spec["landlock"])
    landlock = importlib.util.module_from_spec(source)
    source.loader.exec_module(landlock)
    kernel = landlock.restrict(
        [Path(item) for item in spec["read"]], [Path(item) for item in spec["write"]]
    )
    _install_hook(spec["forbidden"], spec["read"] + spec["write"], work / "violations.jsonl")
    outcome: dict[str, object] = {"isolation": "landlock" if kernel else "python-audit-hook"}
    import pickle
    import time

    started = time.perf_counter()
    try:
        function, args = pickle.loads((work / "call.pickle").read_bytes())
        (work / "value.pickle").write_bytes(pickle.dumps(function(*args)))
        outcome["ok"] = True
    except BaseException as exc:
        outcome.update(ok=False, error=f"{type(exc).__name__}: {exc}", trace=traceback.format_exc())
    outcome["seconds"] = round(time.perf_counter() - started, 3)
    outcome["peak_memory_mb"] = _peak_memory_mb()
    (work / "outcome.json").write_text(json.dumps(outcome), encoding="utf-8")
    return 0


def _peak_memory_mb() -> int | None:
    try:
        import resource
    except ImportError:
        return None
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(peak / (1024 * 1024 if sys.platform == "darwin" else 1024))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1]))
