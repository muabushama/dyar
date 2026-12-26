# Handoff — Phase 0A

## For the next agent

You are taking over **DYAR AI Engine** after Phase 0A scaffold.

- Package root: `dyar-ai-engine/`
- Branch: `feature/dyar-ai-engine` only
- Do not push, merge, or edit `main`
- Do not open a PR unless the owner asks
- Do not download Drive folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc`
- Do not train models
- Do not touch ERP files (`app/`, `server/`, `lib/`, root `AGENTS.md`, etc.)

## How to run

```bash
cd dyar-ai-engine
source .venv/bin/activate   # or bash scripts/setup.sh
python -m dyar_ai_engine doctor
python -m pytest
python -m ruff check src tests
```

## Tests that ran (Phase 0A)

- `python -m pytest` — 40 passed
- `python -m ruff check src tests` — clean
- `python -m dyar_ai_engine doctor` — Python 3.12, CPU, pypdf, Drive download off

## What is already true

- Python 3.12 CPU project with `pyproject.toml` + `requirements.lock`
- CLI foundation, provenance, Decimal money, replaceable PDF backend
- Synthetic fixtures under `tests/fixtures/synthetic/`
- FastAPI `/health` stub (`erp_integration: false`)
- Streamlit scaffold (synthetic banner)
- Docs listed in `README.md`

## Next likely phase (0B)

Owner-approved only: local data-root layout, file-type inventory, still **no** automatic Drive download.

## Deploy risk (read before any push)

GitHub Actions workflows: **none**. Hostinger Git auto-deploy is documented for branch **`main` only**. Pushing `feature/dyar-ai-engine` must not change Hostinger. Re-check workflows before every push.

## Owner wait

Stop after pushing this branch. Wait for approval before PR or Phase 0B.
