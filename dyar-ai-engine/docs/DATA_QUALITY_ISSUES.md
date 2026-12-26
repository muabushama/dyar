# Data quality issues (sanitized)

Findings below are from the **synthetic** audit corpus. They illustrate the detector, not real DYAR projects.

## Issue catalog

| Code | Meaning | Typical action |
| --- | --- | --- |
| `missing_project_info` | No info/txt in the project folder | Request source docs |
| `missing_2d_pdf` | No 2D drawing PDF | Request plans |
| `missing_3d_pdf` | No 3D/iso PDF | Request 3D set |
| `missing_xlsx_certificate` | No certificate workbook | Request certificate |
| `missing_original_boq` | No original BOQ workbook | Request BOQ |
| `missing_price_date` | Certificate has no price-date column | Do not treat rates as dated |
| `missing_scale` | 2D PDF text has no scale cue | Do not assume scale |
| `formula_without_cache` | Formula cells have no Excel cached value | Recalculate; never impute 0 |
| `cached_formula_untrusted` | A cached value exists but is not accepted as truth | Recalculate with Decimal |
| `merged_cells` | Merged ranges present | Parse headers carefully |
| `unit_inconsistency` | Mixed units in one sheet | Normalize UOM or leave unmatched |
| `suspicious_calc` | Qty × rate (− discount) ≠ stored total | Flag; do not silently fix |
| `post_construction_info` | as-built / handover-like filename | Exclude from pre-construction targets |
| `target_leakage` | Holdout id found in development files | Block training |
| `incomplete_scope` | Project not complete-eligible | Keep out of holdout pool |
| `duplicate_project` | Same structure fingerprint as another folder | Collapse to canonical anon id |
| `unreadable_pdf` | Encrypted or unreadable PDF | Skip measurement |
| `integrity_mismatch` | Manifest hash/size ≠ local file | Re-sync; do not train |

## Synthetic detector hits (this run)

See [DATA_AUDIT_SUMMARY.md](DATA_AUDIT_SUMMARY.md) for counts. No prices, payments, or project names from the real Drive folder are recorded here.

## Rules

- Never silently modify originals.
- Never assume cached formula values are correct.
- Missing quantities/prices stay missing.
- Holdout certificate targets stay out of development tools.
