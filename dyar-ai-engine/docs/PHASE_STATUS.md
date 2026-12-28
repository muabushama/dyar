# Phase status

| Field | Value |
| --- | --- |
| Phase | **7C** hybrid recovery + prepared vision pilot |
| Status | **MEASURED** — default `v1sel_v2qty`; V3 not preferred |
| Stack | PR #13 → #14 → 7C branch |
| Excel | `*_V3.xlsx` under `$DYAR_ARTIFACT_ROOT/mvp/phase7c/` |
| Independent cert totals | **3/23** after re-ETL |
| Vision | Local 18 images; Gemini prepared, **not called** |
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
- [ ] Owner-authorized Gemini pilot
- [ ] Item F1 above V1
- [ ] CatBoost if ≥20 independent projects
