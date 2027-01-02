"""Write a freeze manifest next to private artifacts. Never prints paths of company files."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from dyar_ai_engine.release.freeze import write_freeze


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m dyar_ai_engine.release")
    parser.add_argument("--artifact-root", type=Path, default=None)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--commit", default=None)
    args = parser.parse_args()
    root = args.artifact_root or Path(os.environ.get("DYAR_ARTIFACT_ROOT") or "artifacts")
    write_freeze(root, args.out, commit=args.commit)
    print("freeze written")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
