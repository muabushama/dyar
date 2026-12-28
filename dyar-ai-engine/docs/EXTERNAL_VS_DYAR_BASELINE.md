# External vs DYAR baseline

Identical development LOPO splits (eight projects, certificate left out, holdout sealed, layout knowledge leak). Catalog rows are not independent projects. No extra broad downloads in 7C.

| Pipeline | Precision | Recall | F1 | Extra (mean) | Missing (mean) |
| --- | --- | --- | --- | --- | --- |
| Historical median (A / V1) | 0.5823 | 0.5730 | 0.5703 | 54.5 | 59.1 |
| Phase 7A v2 (original) | 0.5838 | 0.5186 | 0.5426 | 48.9 | 66.4 |
| Phase 7B v2 + CWICR taxonomy | 0.5838 | 0.5186 | 0.5426 | 48.9 | 66.4 |
| Phase 7C v2 (restacked) | 0.5803 | 0.5231 | 0.5436 | 50.0 | 65.8 |
| Phase 7C v3 (vision-aware optional) | 0.5150 | 0.5801 | 0.5338 | 75.1 | 58.3 |
| Phase 7C B v1sel+v2qty (default) | 0.5823 | 0.5730 | 0.5703 | 54.5 | 59.1 |

CWICR: 13,854 catalog records, 1,726 finishing materials, **0** independent projects, **0** geometry samples, **1/543** DYAR keys reclassified in 7B. External data still produces **no F1 win** over V1.

Quantity WAPE remains better under V2 quantities (B/C/D ≈ 0.93–1.01 vs V1 2.87).
