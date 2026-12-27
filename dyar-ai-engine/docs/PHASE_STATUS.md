# Phase status

| Field | Value |
| --- | --- |
| Phase | **7** (real-data recovery **blocked**) |
| Status | Training **code** complete on synthetic LOPO; **real** sync/train **not started** |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive API this run | **None** (stopped before Google call) |
| Real projects downloaded | **0** |
| Real models trained | **No** |
| Holdout unlocked | **No** |
| Synthetic fallback | **No** |
| Phase 8 | **NO-GO** |
| PR | Not opened |

## Recovery checklist

- [x] Verify branch `feature/dyar-ai-engine` at `8a1adddb` then this report commit
- [x] Inspect CPU/RAM/disk (4 CPU, ~16 GiB, ~245 GiB free)
- [x] Doctor / discover without printing secrets
- [ ] `GOOGLE_SERVICE_ACCOUNT_JSON` present in the **running** pod
- [ ] `DYAR_DRIVE_FOLDER_ID` present
- [ ] Drive Viewer access verified
- [ ] Real discover + sync
- [ ] Real holdout lock
- [ ] Real audit / ETL / phases 1–6 on development files
- [ ] Real LOPO training and sanitized metrics

## Blockers

1. **Auth:** `GOOGLE_SERVICE_ACCOUNT_JSON` missing.
2. **Auth:** `DYAR_DRIVE_FOLDER_ID` missing.
3. Viewer share on folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc` unverified.
4. `DYAR_DATA_ROOT` / `DYAR_ARTIFACT_ROOT` are `/tmp` and not a durable real dataset.
5. Pending unsigned QS / pricing / ML policy ids from earlier reports.

See [REAL_MODEL_EVALUATION.md](REAL_MODEL_EVALUATION.md) for the numbered recovery totals (all blocked).
