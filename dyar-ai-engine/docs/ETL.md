# Dataset engineering (Phase 1)

Reproducible ETL into canonical local tables. **Not training.** Holdout certificate/BOQ targets stay sealed.

## Tables

`projects`, `documents`, `drawing_pages`, `rooms`, `room_dimensions`, `openings`, `materials`, `design_features`, `boq_catalog`, `contracted_quantities`, `executed_quantities`, `price_history`, `variations`, `payment_certificates`, `payments`.

Pydantic models: `dyar_ai_engine.schema.canonical`. JSONL + Parquet under `$DYAR_ARTIFACT_ROOT/etl/v3/` (gitignored).

| Label | Repeated quantity headers | How to write it |
|---|---|---|
| `etl/v1`, `etl/v2` | last column wins; the tables behind the documented results | `DYAR_ETL_REPEATED_HEADERS=last python -m dyar_ai_engine etl` |
| `etl/v3` | settled by the sheet's own arithmetic | `python -m dyar_ai_engine etl` |

The ETL refuses to write rows under a label that does not match how they were read. Evaluation reads
`etl/v2` unless `DYAR_ETL_VERSION=v3` is set.

## Rules

- Preserve `description_original` / `unit_original` and `SourceRef` (document, page, worksheet, cell).
- Presence is `present | zero | missing | unknown | na`. Empty is missing, never zero.
- Interior-finishing taxonomy is Arabic/English and deterministic. Ceramic 60x60 ≠ ceramic 30x30 ≠ porcelain.
- Contracted quantities are `pre_construction`. Certificates/payments/executed quantities are `post_construction`.
- Project-wide BOQ lines stay `allocation=project_scope` with `room_id=null`. No spread across rooms.
- Learned token vocabularies fit **training-fold projects only**; holdout ids are rejected at `fit`.
- Holdout target workbooks are not opened (`HoldoutGuard`).

## Run

```bash
python -m dyar_ai_engine etl --synthetic
```

Stdout is counts only. Real Drive trees require [DATASET_SETUP.md](DATASET_SETUP.md) then `audit` then `etl` without `--synthetic`.
