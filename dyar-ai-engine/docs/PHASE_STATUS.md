# Phase status

| Field | Value |
| --- | --- |
| Phase | **7A.1** hybrid V3 accuracy recovery |
| Status | **MEASURED** — V3 not preferred; default `v1sel_v2qty` |
| Branch | `cursor/phase-7a-project-aware-4caf` (PR #13) |
| Real prediction generated | **Yes** (V3 workbooks private) |
| Excel outputs | **Yes** (`*_V3.xlsx` under artifact root `mvp/phase7a1/`) |
| Models trained | **k-NN / optional ridge only**; CatBoost ineligible (n=8) |
| Holdout unlocked | **No** |
| Synthetic fallback | **No** |
| Remote vision | **Disabled**; local pilot 18 images / 8 pages |
| Independent cert totals | **3/23** after re-ETL |
| 3D generation | **Deferred** (historical design-service BOQ lines kept) |
| Phase 7 LOPO train | **Not started** (`train` still synthetic-only) |
| ERP / main | **Unchanged** |

## Checklist

- [x] Preserve V1 and V2 as reproducible baselines
- [x] V3 hybrid selection; do not drop historical design-service lines
- [x] LOPO A–D on eight development projects
- [x] Required vs optional coverage reported separately
- [x] V2 quantity methods retained; WAPE by unit reported
- [x] Financial ETL re-run; 3/23 independent totals (not formula-support)
- [x] Local vision pilot; Gemini/OpenAI adapters still disabled
- [x] V3 Excel in private artifacts
- [ ] Item F1 above historical-median baseline (V3 did not; B matches V1 F1)
- [ ] Owner-approved price book / paid vision
- [ ] Responsible CatBoost if ≥20 independent projects
