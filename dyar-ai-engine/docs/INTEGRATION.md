# Integration into `feature/dyar-ai-engine`

Owner-approved. History preserved with a no-fast-forward merge. No `main`. No ERP. No production deploy.

## SHAs

| | SHA |
| --- | --- |
| Integration merge | `c6716378b94a2f22da89a3a9a9f435cd6362cc17` |
| Freeze RC (models) | `8a8118eff527fe4f5e7a15e261887e0b6c4eb9dd` |
| Blind report | `21bf96e1c7b3e55ae4b57cf76bf5bb23ee719a69` |

Engine **0.9.2** at integration; V1.1 continuation is **0.9.3**. Default **`v1sel_median`**. ETL **v3**. Protocol **eval-2**. Status **CONDITIONAL INTERNAL PILOT**.

V1.1 lives on an isolated branch. See [V11_PILOT.md](V11_PILOT.md). Do not treat V1.1 as a new freeze.

## Stack (dependency order)

`#13` → `#14` → `#16` → `#23` → `#24` → `#25` → `#26` → `#27` → `#28`

All 74 commits from that stack land only under `dyar-ai-engine/`.

## Restore, predict, UI

See [MODEL_RESTORE_GUIDE.md](MODEL_RESTORE_GUIDE.md) and [USER_GUIDE_AR.md](USER_GUIDE_AR.md).

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --pipeline v1sel_median --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine app --port 8501
```

Private model bundle: Agent Store `Library/media/final-release/`.

## Post-integration tests

`python -m pytest` in `dyar-ai-engine`: **448 passed, 1 skipped**. `ruff check src tests` passed.
