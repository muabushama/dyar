# Handoff — product release candidate

## For the next agent

Standalone product is a **CONDITIONAL INTERNAL PILOT** on **`feature/dyar-ai-engine`**. Default **`v1sel_median`** on `etl/v3`, contracted targets, protocol eval-2. Freeze RC `8a8118e`. Integration merge `c671637`. The locked ninth project was opened once after freeze; see [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md). Do not retrain on that holdout. Do not merge to `main`. Do not call Gemini unless `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved`. CatBoost stays gated.

```bash
cd dyar-ai-engine
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine app --port 8501
python -m dyar_ai_engine.evaluation blind-verify --manifest <freeze.json>
```

Private: `Library/media/final-release/`, `Library/media/final-training-opt/`, and `Library/media/blind-acceptance/`.

- [FINAL_RELEASE_REPORT.md](FINAL_RELEASE_REPORT.md)
- [MODEL_RESTORE_GUIDE.md](MODEL_RESTORE_GUIDE.md)
- [RELEASE_LIMITATIONS.md](RELEASE_LIMITATIONS.md)
- [USER_GUIDE_AR.md](USER_GUIDE_AR.md)
- [MODEL_CARD.md](MODEL_CARD.md)
- [BLIND_EVALUATION_PROCEDURE.md](BLIND_EVALUATION_PROCEDURE.md)
- [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md)
- [INTEGRATION.md](INTEGRATION.md)
