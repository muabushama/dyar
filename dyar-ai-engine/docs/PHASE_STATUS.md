# Phase status

| Field | Value |
| --- | --- |
| Phase | **1** dataset engineering (canonical ETL) |
| Status | Complete on synthetic corpus (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Real audit this run | **No** (synthetic only) |
| Real ETL this run | **No** (synthetic only) |
| Holdout targets unused | **Yes** (synthetic pytest) |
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
- [x] Development audit: info, 2D/3D PDFs, XLSX certificates
- [x] Originals never modified; cached formulas never trusted
- [x] Private reports under `DYAR_ARTIFACT_ROOT` only
- [x] Sanitized git docs only
- [x] No training
- [ ] Real-project audit (blocked: no synced dataset)

## Acceptance (1)

- [x] Reproducible ETL with pandas, Pydantic, openpyxl
- [x] Canonical tables: projects, documents, drawing_pages, rooms, room_dimensions, openings, materials, design_features, boq_catalog, contracted_quantities, executed_quantities, price_history, variations, payment_certificates, payments
- [x] Arabic/English interior-finishing taxonomy; specs not merged
- [x] Original source values + document/page/worksheet/cell refs preserved
- [x] Presence: present / zero / missing / unknown / na (empty ≠ zero)
- [x] Pre-construction contracted vs post-construction executed/certificates
- [x] Project-wide quantities not allocated to rooms without evidence
- [x] Learned preprocessing fit on training-fold projects only
- [x] Holdout certificate/BOQ targets unused
- [x] Processed tables under `DYAR_ARTIFACT_ROOT` only
- [x] Commit schemas, code, tests, sanitized docs only
- [ ] Real-project ETL (blocked: no synced dataset)

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md) (service account Viewer share; env secrets; data/artifact roots).
2. After real sync, re-run `audit` then `etl` (without `--synthetic`) and keep filled extracts out of git.
