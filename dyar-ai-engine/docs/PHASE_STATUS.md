# Phase status

| Field | Value |
| --- | --- |
| Phase | **7D** local semantic vision |
| Status | **MEASURED** — default `v1sel_v2qty`; V3 and vision strategies not preferred |
| Stack | PR #13 → #14 → #16 (7C and 7D) |
| Excel | `$DYAR_ARTIFACT_ROOT/mvp/phase7d/`; V3 under `mvp/phase7c/` |
| Independent cert totals | **3/23** after re-ETL |
| Vision | SmolVLM2-2.2B on CPU, 157/157 development renders; Gemini **not called** |
| Proposed Gemini id | `gemini-3.5-flash-lite` |
| CWICR | optional taxonomy; 0 extra projects |
| Holdout | sealed |
| 3D generation | deferred |
| ERP / main | unchanged |

## Checklist

- [x] Preserve V1, V2 quantities, CWICR optional, Excel, Streamlit, holdout
- [x] Hybrid V3; design-service BOQ lines kept; required vs optional measured
- [x] Vision features used in selection (optional unless text-corroborated)
- [x] Sensitivity: items/optional/qty change
- [x] Gemini budget, retries, schema, cache, disablement
- [x] Formula audit + ETL re-run (3/23)
- [x] LOPO A–D
- [x] Free local multimodal model; A/B/C on identical folds ([report](VISION_LOCAL_MODEL_REPORT.md))
- [x] Workbook totals sum required rows only
- [ ] Human check of visual finishes (`Render review` sheet)
- [ ] Owner-reviewed canonical item mapping
- [ ] Owner-authorized Gemini pilot
- [ ] Item F1 meaningfully above V1
- [ ] CatBoost if ≥20 independent projects
