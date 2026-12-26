# Data audit summary (sanitized)

**Corpus:** synthetic Phase 0C fixtures only. Real Drive credentials were not present, so this is **not** an audit of folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc`. Do not treat these numbers as real-project findings.

Private detailed report: `$DYAR_ARTIFACT_ROOT/audit/` (gitignored).

## Split (locked before any certificate target read)

| Item | Value |
| --- | --- |
| Projects in corpus | 5 |
| Duplicate projects | 1 |
| Complete eligible (info + 2D + 3D + certificate, not a duplicate) | 3 |
| Locked final holdout | 1 |
| Development projects (unique, not holdout) | 3 |
| Target values used to choose holdout | **No** |
| Originals modified | **No** |

Holdout identity is a stable anonymous id (`anon-` + 12 hex chars) from dataset id + folder path. Eligibility is document-class presence only.

## Integrity

No real Drive manifest was available. Synthetic files were hashed before/after the audit; originals were unmodified.

## Issue counts (development content + structural gaps)

| Code | Count |
| --- | --- |
| duplicate_project | 1 |
| incomplete_scope | 1 |
| missing_3d_pdf | 1 |
| missing_xlsx_certificate | 1 |
| missing_original_boq | 1 |
| missing_price_date | 1 |
| missing_scale | 4 |
| formula_without_cache | 3 |
| merged_cells | 1 |
| suspicious_calc | 1 |
| unit_inconsistency | 1 |
| post_construction_info | 1 |

Holdout certificate/BOQ **contents** were not parsed. Cached formula values are never treated as ground truth.

## Next

Owner must complete [DATASET_SETUP.md](DATASET_SETUP.md), run `discover`/`sync`, then re-run `python -m dyar_ai_engine audit` on the private tree. Git docs will then be regenerated from sanitized counts only.
