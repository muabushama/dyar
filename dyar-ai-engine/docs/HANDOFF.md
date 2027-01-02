# Handoff — final training

## For the next agent

The default strategy is **`v1sel_median`**: V1 item selection with historical median quantities. `v1sel_v2qty` stays selectable. Training rows, targets and prices default to **`etl/v3`**. The primary item-target rule is **`contracted`**. `contracted_or_billed` remains reported beside it and is not primary. The locked project stays sealed. Do not run the blind evaluation unless the owner asks. Do not merge without owner approval. Do not call Gemini until `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` is set by the owner. CatBoost stays gated (8 independent projects, gate is 20).

Working line classes, chosen from the file pattern rather than a line-by-line owner review of every row: a blank or zero contracted line that was never billed is an unused shared-template line and is not a required prediction; a line with no contracted quantity that was later billed is an addition or variation agreed during the work and is not a required prediction, because the estimator works from drawings and design before execution. Project items with no billing columns stay unresolved and ignored on both sides.

On the frozen harness, v3, identical folds, contracted targets, **retrieval-corrected runtime**: required precision 0.5701, recall 0.5896, F1 0.5724, all-target quantity error 0.5398, comparable cost error 0.6851. Previously published quantity 0.5356 and cost 0.6756 were measured before unused-template exclusion; they are not this runtime.

Final training ran one bounded pass. Owner A–G were scored. None cleared promotion (mean paired gain ≥ 0.02 and Holm p ≤ 0.05 on required F1, without a quantity or cost regression). Drawing floor area is now 4 of 8 development projects (was 2 of 8). Drawing-derived lines on engineering arm D: 28 of 690 (was 16 of 690). Ceiling, wall, door and window quantities stay missing. Historical fallback is not engineering success. Keep the default. 0 matcher auto-approvals; 51 high-impact candidates remain in the private owner-review workbook. External models stay private and unused as DYAR project models. Owner aspirational targets remain unmet.

Private bundle (Agent Store Library): `media/final-training-opt/` including `DYAR_Predicted_BOQ_FINAL.xlsx`, `DYAR_Forecast_Certificate_FINAL.xlsx`, `DYAR_Model_Comparison.xlsx`, `DYAR_Calculation_Audit.xlsx`, `DYAR_Canonical_Review.xlsx`.

```bash
cd dyar-ai-engine
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v1sel_v2qty --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v1sel_median_eng --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine.evaluation run --experiment v1sel_median --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment sup_median --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment canon_median --train-version v3 --target-version v3 --identity-map <eval-identity.json>
python -m dyar_ai_engine.evaluation run --experiment eng_median --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment ext_qty --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment finance_median --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment owner_hybrid --train-version v3 --target-version v3
```

- [FINAL_MODEL_TRAINING_REPORT.md](FINAL_MODEL_TRAINING_REPORT.md)
- [FINAL_DEVELOPMENT_EVALUATION.md](FINAL_DEVELOPMENT_EVALUATION.md)
- [EXTERNAL_DATA_CONTRIBUTION.md](EXTERNAL_DATA_CONTRIBUTION.md)
- [MODEL_CARD.md](MODEL_CARD.md)
- [HYBRID_ACCURACY_RECOVERY.md](HYBRID_ACCURACY_RECOVERY.md)
- [ENGINEERING_QUANTITY_REPORT.md](ENGINEERING_QUANTITY_REPORT.md)
- [EVALUATION_PROTOCOL.md](EVALUATION_PROTOCOL.md)
- [CANONICAL_BOQ_MAPPING_REPORT.md](CANONICAL_BOQ_MAPPING_REPORT.md)
