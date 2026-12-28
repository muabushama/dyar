# Phase status

| Field | Value |
| --- | --- |
| Phase | **7A** project-aware prediction |
| Status | **WORKING MVP + MEASURED v2** (item F1 not improved; quantity WAPE improved) |
| Branch | `feature/dyar-ai-engine` |
| Real prediction generated | **Yes** (v2 workbooks private) |
| Excel outputs | **Yes** (`*_V2.xlsx` under artifact root) |
| Models trained | **k-NN / optional ridge only**; CatBoost ineligible (n=8) |
| Holdout unlocked | **No** |
| Synthetic fallback | **No** |
| Remote vision | **Disabled** (see VISION_PILOT_REQUIREMENTS.md) |
| 3D generation | **Deferred** |
| Phase 7 LOPO train | **Not started** (`train` still synthetic-only) |
| ERP / main | **Unchanged** |

## Checklist

- [x] Project features from PDFs/info used in quantities
- [x] Provider-independent vision interface; remote disabled
- [x] Spec-collapse + rare-item confirm vs frequent retrieval
- [x] LOPO baseline vs v2 on eight development projects
- [x] Sensitivity: quantities/costs change with area
- [x] Safe formula extras (IFERROR, AVERAGE, AND/OR, …); ETL parquet not re-run
- [ ] Item F1 above historical-median baseline
- [ ] Owner-approved price book / Gemini vision pilot
- [ ] Responsible CatBoost if ≥20 independent projects
