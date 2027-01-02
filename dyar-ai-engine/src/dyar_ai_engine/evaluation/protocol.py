"""Frozen protocol identity. Changing a listed source needs a new version and a new hash."""

from __future__ import annotations

import hashlib
from pathlib import Path

from dyar_ai_engine.evaluation.errors import ProtocolError

PROTOCOL_VERSION = "eval-1"
PRIMARY_ENDPOINT_ITEMS = "required.macro.f1"
PRIMARY_ENDPOINT_QUANTITY = "quantity.all_target_error"
MIN_GAIN = 0.02
MAX_REGRESSION = 0.02
LISTED_F1_TOLERANCE = 0.01
SIGNIFICANCE = 0.05
BOOTSTRAP_SEED = 20270102
BOOTSTRAP_DRAWS = 2000

# Sources whose definitions are frozen with this protocol version.
FROZEN_SOURCES = (
    "errors.py",
    "fold.py",
    "guards.py",
    "identity.py",
    "metrics.py",
    "protocol.py",
    "stats.py",
    "targets.py",
)

# Filled after the sources settle. The freeze test fails if a source changes without a bump.
PROTOCOL_HASH = "8e47912643598d601cf4df18f99de9b1b610d15f6c5aaf79b948f4eaf3c9555e"


def protocol_hash() -> str:
    root = Path(__file__).resolve().parent
    digest = hashlib.sha256()
    digest.update(PROTOCOL_VERSION.encode("ascii") + b"\0")
    for name in FROZEN_SOURCES:
        digest.update(name.encode("ascii") + b"\0")
        digest.update(_normalized(root / name))
    return digest.hexdigest()


def _normalized(path: Path) -> bytes:
    text = path.read_text(encoding="utf-8")
    if path.name == "protocol.py":
        lines = [
            'PROTOCOL_HASH = ""' if line.startswith("PROTOCOL_HASH = ") else line
            for line in text.splitlines()
        ]
        text = "\n".join(lines) + "\n"
    return text.encode("utf-8")


def assert_frozen() -> str:
    current = protocol_hash()
    if PROTOCOL_HASH and current != PROTOCOL_HASH:
        raise ProtocolError(
            "a frozen evaluation source changed; bump PROTOCOL_VERSION and PROTOCOL_HASH"
        )
    return current
