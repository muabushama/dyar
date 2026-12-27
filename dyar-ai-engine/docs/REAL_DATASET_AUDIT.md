# Real dataset audit (sanitized)

**Status: real Drive corpus audited. Training not started.**

Branch: `feature/dyar-ai-engine`. Checkpoint at start: `49cd734`. No synthetic fallback. Holdout targets stayed sealed.

## Access

`python -m dyar_ai_engine doctor` reported `drive_ingest_ready: true` and `drive_credentials_present: true`.

Google Drive authentication succeeded with the read-only service account. An access token was retrieved. The configured dataset folder was reachable. Recursive listing with pagination returned **10** folders and **37** files.

Injected `DYAR_DATA_ROOT` / `DYAR_ARTIFACT_ROOT` values were not usable absolute paths on this Windows VM. Dedicated directories outside the Git checkout were used instead. Those trees are isolated from synthetic fixtures.

## Discovery

| Item | Value |
| --- | --- |
| Root folders | **10** (9 projects + 1 non-project template) |
| Real projects | **9** |
| Files | **37** |
| PDF | **22** |
| XLSX | **13** |
| ZIP | **2** (development archives contain JPEG members) |
| TXT project-info files | **0** |
| Duplicate projects | **0** |
| Duplicate SHA-256 groups among project files | **0** |
| Duplicate SHA-256 group involving the template folder | **1** |

Original filenames and folder structure were preserved outside git. Source documents were not modified.

## Holdout

Holdout was locked from document completeness and anonymous id after non-target files were available and **before** certificate/BOQ contents were opened.

| Item | Value |
| --- | --- |
| Holdout locked | **Yes** |
| Target values used for split | **No** |
| Development projects | **8** |
| Holdout target workbooks on disk | **0** |
| Holdout rows in executed quantities / prices | **0** |

After sealing, the holdout project has drawings only on disk. That is expected.

## Development content findings

Authorized development workbooks: **10** files, **24** sheets. Detected headers include quantity, rate, unit, and total on all scanned sheets. Date, discount, variation, material-cost, and labor-cost headers were **not** detected.

| Audit issue | Count |
| --- | --- |
| `cached_formula_untrusted` | 9319 |
| `missing_project_info` | 9 |
| `missing_price_date` | 23 |
| `merged_cells` | 24 |
| `unit_inconsistency` | 21 |
| `missing_original_boq` | 8 |
| `incomplete_scope` | 5 |
| `missing_3d_pdf` | 4 |
| `missing_scale` | 2 |
| `missing_xlsx_certificate` | 1 (sealed holdout) |
| `suspicious_calc` | 1 |

Indoor/outdoor area words appear in some workbook header/top-row text, but no project-info TXT exists and no measured indoor/outdoor areas were extracted as labels.

## ETL extract (development only)

| Table | Rows |
| --- | --- |
| Executed quantities | 1753 |
| Price history | 1626 |
| Payment certificates | 21 |
| BOQ catalog | 7 |
| Contracted quantities | 2 |
| Drawing pages | 322 |
| Rooms from schedules | 0 |
| Design features | 0 |
| Variations | 0 |
| Payments | 0 |

Executed quantity presence: 1250 present, 275 zero, 210 missing, 18 unknown. Price amounts: 1597 present, 29 missing. Price dates present: **0**. Certificate totals present: **0**. Reconciliation: 42 executed-only, 1 both.

Cached Excel formula results were not trusted. Missing values were left missing.

## Unresolved rules

- Project metadata TXT is absent for every real project.
- Original BOQ is absent for 8 projects; contracted quantities are almost absent.
- Certificate totals were not recovered as a single trusted value.
- Unit rates have no usable price dates.
- Material vs labor split is not present in detected headers.
- Variations, discounts, and payments were not extracted as labelled records.
- Drawing scale and room areas were not recovered from real plans.
- 3D design feature labels were not recovered.
- ZIP JPEG archives are additional documents, not classified as drawings or certificates.
