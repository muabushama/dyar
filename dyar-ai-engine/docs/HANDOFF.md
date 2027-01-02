# Handoff — finalization accuracy

## For the next agent

The default strategy is **`v1sel_median`**: the same item selection as the previous default, with historical median quantities. `v1sel_v2qty` stays selectable. Training rows, targets and prices default to **`etl/v3`** in the estimator. The primary item-target rule is **`contracted`**. `contracted_or_billed` remains reported beside it and is not primary. The locked project stays sealed. Do not run the blind evaluation unless the owner asks. Do not merge without owner approval. Do not call Gemini until `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` is set by the owner.

Working line classes, chosen from the file pattern rather than a line-by-line owner review of every row: a blank or zero contracted line that was never billed is an unused shared-template line and is not a required prediction; a line with no contracted quantity that was later billed is an addition or variation agreed during the work and is not a required prediction, because the estimator works from drawings and design before execution. Project items with no billing columns stay unresolved and ignored on both sides.

On the frozen harness, v3, identical folds, contracted targets: required precision 0.5701, recall 0.5896, F1 0.5724, all-target quantity error 0.5356, comparable cost error 0.6756 for the default. All-target quantity error is 0.5356, against 0.5702 for `v1sel_v2qty`. The quantity endpoint promotes the median. The item endpoint does not. Owner targets remain unmet. See [FINAL_DEVELOPMENT_EVALUATION.md](FINAL_DEVELOPMENT_EVALUATION.md).

Later measured candidates did not replace that default. Retrieval-scope (unused template rows excluded from contracted-work evidence) now lives in historical retrieval. On the same folds it keeps required F1 0.5724 and moves quantity error to 0.5398 and cost error to 0.6851. Supervised selection plus median (arm B) scored required F1 0.5775; item gain 0.0051 is below 0.02, and quantity and cost are worse. Canonical identities plus median (arm C) scored 0.5737 / 0.5355 / 0.6819; not promoted. Engineering quantities fired on 16 of 690 lines and 2 of 8 projects; arms D and E did not improve quantity or cost. Matcher: 0 auto-approved mappings; 51 high-impact candidates exported for owner review. External models stay private and unused as DYAR project models. Status is measured. Owner targets remain unmet. See [HYBRID_ACCURACY_RECOVERY.md](HYBRID_ACCURACY_RECOVERY.md).

```bash
cd dyar-ai-engine
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v1sel_v2qty --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine.evaluation run --experiment v1sel_median --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment sup_median --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment canon_median --train-version v3 --target-version v3 --identity-map <eval-identity.json>
python -m dyar_ai_engine.evaluation run --experiment eng_median --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment hybrid_supported --train-version v3 --target-version v3
```

- [HYBRID_ACCURACY_RECOVERY.md](HYBRID_ACCURACY_RECOVERY.md)
- [FINAL_DEVELOPMENT_EVALUATION.md](FINAL_DEVELOPMENT_EVALUATION.md)
- [EXTERNAL_TRAINING_READINESS.md](EXTERNAL_TRAINING_READINESS.md)
- [EVALUATION_PROTOCOL.md](EVALUATION_PROTOCOL.md)
- [ENGINEERING_QUANTITY_REPORT.md](ENGINEERING_QUANTITY_REPORT.md)
- [CANONICAL_BOQ_MAPPING_REPORT.md](CANONICAL_BOQ_MAPPING_REPORT.md)
- [VISION_LOCAL_MODEL_REPORT.md](VISION_LOCAL_MODEL_REPORT.md)
