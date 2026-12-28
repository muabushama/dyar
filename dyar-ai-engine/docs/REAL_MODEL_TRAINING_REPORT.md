# Real-data model training eligibility (Phase 7A)

Development set: eight projects. Holdout sealed. Synthetic rows were not used.

| Task | Independent projects (typical) | Decision |
| --- | --- | --- |
| Item presence / catalog selection | 8 projects, 543 hashed keys | **Not trained.** Keys are too sparse (many appear in one project). Retrieval + rules only. |
| Quantity, area-type m² families | Often 2–7 projects per key | **k-NN** on similar training projects when neighbors have the item. Ridge intercept-only is eligible at n≥4 but is equivalent to a shrink toward the mean and is labeled `trained_model` only if used. |
| Quantity, count / lump units | Same | **Not area-normalized.** Per-room rule only when room_count is extracted. |
| CatBoost | Need ≥20 independent projects | **Ineligible.** |
| Regularized random forest | n≥4 per key, no useful covariates | **Not fitted.** Indoor area is missing for historical peers. |
| Unit rates | Undated historical medians | **Not a market model.** |

Every mapping is fit inside the leave-one-project training fold (the left-out certificate is excluded from the index). No row-level random split.

`train` without `--synthetic` remains blocked. This phase did not run Phase 7 CatBoost LOPO.

Trained vs retrieval: k-NN and ridge (when used) are small-data estimators on training-fold quantities. Item choice is retrieval/rules, not a classifier.
