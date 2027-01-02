# Handoff — finalization integration

## For the next agent

The default strategy is **`v1sel_median`**: the same item selection as the previous default, with historical median quantities. `v1sel_v2qty` stays selectable. Training rows, targets and prices default to **`etl/v3`** in the estimator. The locked project stays sealed. Do not run the blind evaluation unless the owner asks. Do not merge without owner approval. Do not call Gemini until `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` is set by the owner.

On the frozen harness, v3, identical folds: required-item F1 is 0.5724 for the new default. All-target quantity error is 0.5356, against 0.5702 for `v1sel_v2qty`. The quantity endpoint promotes the median. The item endpoint does not. Owner targets are still far away. See [FINAL_DEVELOPMENT_EVALUATION.md](FINAL_DEVELOPMENT_EVALUATION.md).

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
