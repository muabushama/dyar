# Dataset readiness (sanitized)

Status: **not ready for training**. Phase 1 ETL ran on **synthetic** fixtures because Drive secrets were missing. No model was trained.

## Real dataset

| Gate | State |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Absent |
| Folder shared with service account as Viewer | Unknown / not verified |
| `DYAR_DATA_ROOT` tree from Drive | Absent |
| Private manifest | Absent |
| Real holdout lock | Not created |

Owner setup: [DATASET_SETUP.md](DATASET_SETUP.md). Do not make the original folder public.

## Synthetic corpus (software tests only)

| Gate | State |
| --- | --- |
| Anonymous project ids | Yes |
| Duplicate detection | Yes (1 duplicate pair) |
| Deterministic project-level split | Yes |
| Locked holdout (complete eligible, not chosen from targets) | Yes |
| Holdout targets excluded from development parsers | Yes (pytest) |
| Canonical ETL (synthetic) | Yes — holdout targets unused |
| Originals unmodified | Yes |
| Cached Excel values trusted | **No** (never) |

## Training

Forbidden until a later owner-approved phase with an evaluation report. The synthetic set is **not** an evaluation set ([EVALUATION_PROTOCOL.md](EVALUATION_PROTOCOL.md)).
