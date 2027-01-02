# Handoff — finalization integration

## For the next agent

The default strategy is **`v1sel_median`**: the same item selection as the previous default, with historical median quantities unless a drawing quantity can be computed from a written dimension or a validated engineering rule. `v1sel_v2qty` stays selectable. Training rows, targets and prices default to **`etl/v3`** in the estimator. The primary item-target rule is **`contracted`**. Retrieval frequency counts only a positive contracted quantity; a blank or zero listed line is unused template scope and does not count as work. Catalog text and prices stay usable. `mvp/evaluate.py` `actual_rows` remains the legacy listed-item reference scorer and is not a learning target. The official harness scores `contracted`. `contracted_or_billed` remains reported beside it and is not primary. The locked project stays sealed. Do not run the blind evaluation unless the owner asks. Do not merge without owner approval. Do not call Gemini until `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` is set by the owner.

Working line classes, chosen from the file pattern rather than a line-by-line owner review of every row: a blank or zero contracted line that was never billed is an unused shared-template line and is not a required prediction; a line with no contracted quantity that was later billed is an addition or variation agreed during the work and is not a required prediction, because the estimator works from drawings and design before execution. Project items with no billing columns stay unresolved and ignored on both sides.

On the frozen harness, v3, identical folds, contracted targets: required precision 0.5701, recall 0.5896, F1 0.5724, all-target quantity error 0.5356, comparable cost error 0.6756 for the default. All-target quantity error is 0.5356, against 0.5702 for `v1sel_v2qty`. The quantity endpoint promotes the median. The item endpoint does not. Owner targets remain unmet. See [FINAL_DEVELOPMENT_EVALUATION.md](FINAL_DEVELOPMENT_EVALUATION.md).

```bash
cd dyar-ai-engine
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v1sel_v2qty --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine.evaluation run --experiment v1sel_median --train-version v3 --target-version v3
```

- [FINAL_DEVELOPMENT_EVALUATION.md](FINAL_DEVELOPMENT_EVALUATION.md)
- [EXTERNAL_TRAINING_READINESS.md](EXTERNAL_TRAINING_READINESS.md)
- [EVALUATION_PROTOCOL.md](EVALUATION_PROTOCOL.md)
- [ENGINEERING_QUANTITY_REPORT.md](ENGINEERING_QUANTITY_REPORT.md)
- [CANONICAL_BOQ_MAPPING_REPORT.md](CANONICAL_BOQ_MAPPING_REPORT.md)
- [VISION_LOCAL_MODEL_REPORT.md](VISION_LOCAL_MODEL_REPORT.md)
