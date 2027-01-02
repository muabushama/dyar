# V1.1 practical pilot

Isolated continuation from integrated checkpoint `695c5ffd43eab26d876231b65be936b050642759`. Engine **0.9.3**. Default remains **`v1sel_median`**. ETL **v3**. Protocol **eval-2**. Status **CONDITIONAL INTERNAL PILOT**.

The previous freeze and the ninth-project blind result are preserved. This release does not retrain.

## Restore (no retrain)

Private bundles live outside git:

- `Library/media/final-release/` — freeze, workbooks, SHA256SUMS
- `Library/media/final-training-opt/` — training artifacts, SHA256SUMS

```bash
cd dyar-ai-engine
sha256sum -c /path/to/Library/media/final-release/SHA256SUMS
sha256sum -c /path/to/Library/media/final-training-opt/SHA256SUMS
python -m dyar_ai_engine app --port 8501
```

Loopback only (`127.0.0.1`). No public tunnel.

Authorized testing: sign in on this machine and use the Arabic app. Download Excel from **تنزيل ملفات إكسل**.

## New on this branch

1. Explicit CPU-only SmolVLM2 analysis of newly uploaded designs (`vision-analyze`). Cache-first, progress, cancel, no paid APIs.
2. Engineer measurements for rooms, dimensions, walls, openings, finishes, and contractual scope. Supported BOQ quantities use engineering rules and are labelled `verified_measurement`.
3. Export/import of the 51 high-impact mapping candidates. Approve / Reject / Edit. No auto-approve.
4. Incremental archive of completed projects. Inputs stay separate from labels. Duplicates detected. No automatic retrain.
5. Approved corrections export (`DYAR_Approved_Corrections.xlsx`). Only explicit training approval makes rows eligible labels.

## Evaluation integrity

The original ninth project remains a historical blind result. It is refused as a training archive identity. The next independent evaluation requires a genuinely new unseen project. No accuracy claim is made without that evaluation.

## Pilot Excel

| File | Meaning |
| --- | --- |
| `DYAR_BOQ.xlsx` | Draft bill of quantities |
| `DYAR_Forecast_Certificate.xlsx` | Banner: مستخلص متوقع — غير معتمد للصرف |
| `DYAR_Calculation_Audit.xlsx` | Arithmetic audit |
| `DYAR_Canonical_Review.xlsx` | 51 provisional mapping candidates |
| `DYAR_Approved_Corrections.xlsx` | Original prediction vs approved correction |

## Authorized internal pilot (this branch)

Run `est-20270102T050144Z-2c8ba68c81ba` on a development project (holdout excluded).

| Measure | Result |
| --- | --- |
| Lines | 85 |
| Engineer-verified quantities | 12 |
| Remaining historical / other | 73 |
| Floor / ceiling / walls / perimeter | 46 / 46 / 114 m² / 38 m |
| Doors / windows entered | 3 / 3 |
| Canonical candidates exported | 51 |
| Forecast banner | مستخلص متوقع — غير معتمد للصرف |
| SHA256SUMS freeze / training | 20/20 and 90/90 OK |
| Tests | 456 passed, 1 skipped |

Private copies: Agent Store `media/v11-pilot/`. App: `python -m dyar_ai_engine app --port 8502` on `127.0.0.1` only.

SmolVLM2 weights were not present on this VM. Cached-page skip and cancellation are tested. Live CPU inference needs `scripts/fetch_vlm.sh` on the owner machine.

## Remaining limits

Drawing-derived lines and missing ceiling/wall/opening quantities on the frozen eight-project set are unchanged until an engineer enters measurements on a run. Visual observations are review candidates, not quantities. Commercial targets (0.85 / 0.90 / 0.87 F1, 0.15 qty, 0.10 cost) remain unmet until a new unseen evaluation. No accuracy improvement is claimed.
