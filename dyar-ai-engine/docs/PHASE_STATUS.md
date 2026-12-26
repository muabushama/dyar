# Phase status

| Field | Value |
| --- | --- |
| Phase | **0A** scaffold |
| Status | Complete (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| Base SHA | `93253e9aebc0d0548c385325929374f693a8576e` (`main`) |
| ERP files modified | **No** |
| Drive download | Disabled |
| Model training | Not started |
| PR | Not opened (owner: wait for approval) |

## Acceptance (0A)

- [x] Repo/branch safety inspected; default branch unchanged
- [x] GitHub Actions: zero workflows; Hostinger deploys `main` only
- [x] Python 3.12 CPU environment
- [x] Isolated project under `dyar-ai-engine/`
- [x] `pyproject.toml` with requested libraries (PyMuPDF optional/AGPL)
- [x] `requirements.lock` pinned
- [x] pytest + Ruff config
- [x] Private-data exclusion policy
- [x] `.gitignore` + `.cursorignore`
- [x] `.env.example` empty placeholders
- [x] Scoped `AGENTS.md`
- [x] CLI foundation
- [x] Synthetic fixtures only
- [x] Setup documented (`README.md`, `scripts/setup.sh`)
- [x] Automated tests + Ruff (`40 passed`, Ruff clean, `doctor` CPU/pypdf)

## Blockers

None for 0A. Phase 0B waits on owner approval.
