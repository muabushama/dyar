"""Inspect CPU, memory, and disk before heavier fits. CPU-first."""

from __future__ import annotations

import os
import shutil
from pathlib import Path


def inspect_resources() -> dict[str, object]:
    cpu = os.cpu_count() or 1
    mem_mb = _available_mb()
    disk_gb = round(shutil.disk_usage("/").free / (1024**3), 1)
    return {
        "cpu": cpu,
        "mem_available_mb": mem_mb,
        "disk_free_gb": disk_gb,
        "device": "cpu",
        "heavy_ok": cpu >= 2 and mem_mb >= 1024,
    }


def _available_mb() -> int:
    path = Path("/proc/meminfo")
    if not path.is_file():
        return 0
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("MemAvailable:"):
            parts = line.split()
            return int(parts[1]) // 1024
    return 0
