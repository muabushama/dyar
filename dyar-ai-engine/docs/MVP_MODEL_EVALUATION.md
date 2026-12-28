# MVP model evaluation

No learned model was trained on real data in this phase.

| Method | Ran? | Label |
| --- | --- | --- |
| Historical median quantity | Yes | `baseline` / `historical_retrieval` |
| Historical median unit rate | Yes | `historical_reference` (undated) |
| Quantity-per-area | No | indoor area not extracted |
| Similar-project NN | Index used as item frequency, not kNN on area | baseline |
| Ridge / regularized RF | No | allowed features incomplete |
| CatBoost | No | `MIN_CATBOOST_PROJECTS=20` |
| Engineering takeoff rules | No | no verified room polygons |

Leave-one-development-project item detection (catalog key overlap): 73 matched / 100 actual keys. Quantity errors among matched present values: 37. Do not convert these into a single accuracy %.

`python -m dyar_ai_engine train` without `--synthetic` remains blocked. This experiment used `mvp-experiment`, not Phase 7 LOPO training.
