# Phase status

| Field | Value |
| --- | --- |
| Phase | **7B** external catalogs on **7A.1** hybrid stack |
| Status | **CWICR ingested; no F1 gain; V3 not default** |
| Stack | PR #13 then PR #14 |
| Real prediction generated | **Yes** (V3 workbooks private) |
| Excel outputs | **Yes** (`*_V3.xlsx` under `mvp/phase7a1/`) |
| Independent external projects | **0** |
| Canonical external items | **13854** (1726 finishing materials) |
| Models trained | k-NN / optional ridge; CWICR TF-IDF+Ridge (1 DYAR reclass) |
| Holdout unlocked | **No** |
| Remote vision | **Disabled**; local pilot 18 images / 8 pages |
| Independent cert totals | **3/23** after re-ETL |
| 3D generation | **Deferred** (historical design-service BOQ lines kept) |
| ERP / main | **Unchanged** |

## Checklist

- [x] Preserve V1 and V2; V3 hybrid; default `v1sel_v2qty`
- [x] LOPO A–D on eight development projects
- [x] License registry and exclusions (CubiCasa NC, Zenodo 403)
- [x] CWICR catalogs mapped to canonical schema (no EGP conversion)
- [x] Measured against DYAR LOPO (no F1 change from CWICR)
- [ ] Item F1 above historical-median baseline
- [ ] Owner-approved paid vision / Egyptian rate table
- [ ] Responsible CatBoost if ≥20 independent projects
