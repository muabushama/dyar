"""Item identities. A map may merge keys, which changes the targets, so it is always reported."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

from dyar_ai_engine.evaluation.errors import ProtocolError

ORIGINAL = "original"


@dataclass(frozen=True)
class IdentityMap:
    """Scoring-side map from original catalog keys to merged identities.

    A strategy never receives this object. It gets `restricted(...)`, limited to keys that occur
    in its training projects, because the full table names items of the evaluated project.
    """

    name: str = ORIGINAL
    entries: Mapping[str, str] = field(default_factory=dict)

    def __post_init__(self) -> None:
        for source, target in self.entries.items():
            if self.entries.get(target, target) != target:
                raise ProtocolError(f"identity map {self.name!r} is chained at {source!r}")
        if self.name == ORIGINAL and self.entries:
            raise ProtocolError("the original identity map cannot merge keys")

    def of(self, key: str) -> str:
        return self.entries.get(key, key)

    def restricted(self, keys: Iterable[str]) -> dict[str, str]:
        known = set(keys)
        return {key: value for key, value in self.entries.items() if key in known}

    @property
    def fingerprint(self) -> str:
        rows = sorted((key, value) for key, value in self.entries.items() if key != value)
        return hashlib.sha256(json.dumps(rows, ensure_ascii=False).encode("utf-8")).hexdigest()


def load_identity_map(path: Path) -> IdentityMap:
    """JSON: {"name": "...", "entries": {"<original key>": "<merged identity>"}}"""
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    return IdentityMap(name=str(payload["name"]), entries=dict(payload["entries"]))
