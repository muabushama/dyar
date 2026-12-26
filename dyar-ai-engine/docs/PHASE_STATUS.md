# Phase status

| Field | Value |
| --- | --- |
| Phase | **0C** historical dataset audit |
| Status | Complete on synthetic corpus (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Real audit this run | **No** (synthetic only) |
| Model training | Not started |
| PR | Not opened |

## Acceptance (0B)

- [x] Official Google Drive API, read-only service account, `drive.readonly`
- [x] Recursive traversal + pagination; Arabic/English names; nested folders
- [x] PDF/TXT/XLSX plus explicit other-type handling
- [x] Duplicate name/id, path traversal, MIME/size, SHA-256, provider checksums
- [x] Bounded backoff; incomplete download detection; no silent skip
- [x] Versioned private manifest; resumable retrieval; never write to Drive
- [x] gdown refused for the confidential folder
- [x] `docs/DATASET_SETUP.md`
- [ ] Real dataset sync (blocked: no credentials)

## Acceptance (0C)

- [x] Verify manifest/integrity pipeline (tested; no real manifest)
- [x] Stable anonymous project ids (path-based, not targets)
- [x] Duplicate project detection
- [x] Deterministic project-level split
- [x] One complete eligible project locked as holdout **without** target values
- [x] Holdout target contents excluded from development tools (pytest)
- [x] Development audit: info, 2D/3D PDFs, XLSX certificates (formulas, cache, merged cells, BOQ, qty/rate/discount/payment/totals)
- [x] Issue detectors: missing docs, suspicious calcs, units, post-construction, leakage, missing BOQ/price date, incomplete scope
- [x] Originals never modified; cached formulas never trusted
- [x] Private reports under `DYAR_ARTIFACT_ROOT` only
- [x] Sanitized git docs only
- [x] No training
- [ ] Real-project audit (blocked: no synced dataset)

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md) (service account Viewer share; env secrets; data/artifact roots).
2. After real sync, re-run `audit` (without `--synthetic`) and replace sanitized counts. Do not commit datasets.
