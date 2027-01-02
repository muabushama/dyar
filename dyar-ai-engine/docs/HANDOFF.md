# Handoff — product release candidate

## For the next agent

Standalone product is a **CONDITIONAL INTERNAL PILOT**. Default **`v1sel_median`** on `etl/v3`, contracted targets, protocol eval-2. Do not open the locked project. Do not merge without owner approval. Do not call Gemini unless `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved`. CatBoost stays gated.

```bash
cd dyar-ai-engine
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine app --port 8501
python -m dyar_ai_engine.evaluation blind-verify --manifest <freeze.json>
```

Private: `Library/media/final-release/` and `Library/media/final-training-opt/`.

- [FINAL_RELEASE_REPORT.md](FINAL_RELEASE_REPORT.md)
- [MODEL_RESTORE_GUIDE.md](MODEL_RESTORE_GUIDE.md)
- [RELEASE_LIMITATIONS.md](RELEASE_LIMITATIONS.md)
- [USER_GUIDE_AR.md](USER_GUIDE_AR.md)
- [MODEL_CARD.md](MODEL_CARD.md)
- [BLIND_EVALUATION_PROCEDURE.md](BLIND_EVALUATION_PROCEDURE.md)
