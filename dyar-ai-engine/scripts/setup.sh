#!/usr/bin/env bash
# Reproducible local setup for DYAR AI Engine (CPU, Python 3.12).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v python3.12 >/dev/null 2>&1; then
  echo "python3.12 is required" >&2
  exit 1
fi
if ! python3.12 -c "import ensurepip" >/dev/null 2>&1; then
  echo "python3.12 venv/ensurepip is required (Debian: python3.12-venv)" >&2
  exit 1
fi

python3.12 -m venv .venv
# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install -U pip
if [[ -f requirements.lock ]]; then
  python -m pip install -r requirements.lock
  python -m pip install -e ".[dev]" --no-deps
else
  python -m pip install -e ".[dev]"
fi

python -m dyar_ai_engine doctor
python -m pytest
python -m ruff check src tests

echo "Phase 0C environment ready."
