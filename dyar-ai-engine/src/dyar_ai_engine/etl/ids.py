"""Stable row ids from content keys. Not from target values of holdout files."""

from __future__ import annotations

import hashlib


def stable_id(*parts: str, prefix: str) -> str:
    digest = hashlib.sha256()
    for part in parts:
        digest.update(part.encode("utf-8"))
        digest.update(b"\0")
    return f"{prefix}-{digest.hexdigest()[:12]}"
