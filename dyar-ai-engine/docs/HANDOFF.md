# Handoff — product release candidate

## For the next agent

Standalone product is a **CONDITIONAL INTERNAL PILOT**. Permanent working branch is **`develop/dyar-ai-engine`**. Do not modify `feature/dyar-ai-engine` or `main`. Engine **0.9.4**. Default **`v1sel_median`** on `etl/v3`, contracted targets, protocol eval-2. The locked ninth project was opened once after freeze; see [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md). Do not retrain on that holdout. Do not merge to `main`. Do not call Gemini unless `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved`. CatBoost stays gated. Foreign rates are never converted to EGP.

```bash
cd dyar-ai-engine
python -m dyar_ai_engine acquire-global --raw-root "$DYAR_EXTERNAL_RAW"
python -m dyar_ai_engine egypt-prices --capmas "$DYAR_EXTERNAL_RAW/capmas-egypt-retail/prices.parquet"
python -m dyar_ai_engine eval-letters --prior "$DYAR_ARTIFACT_ROOT/evaluation/eval-2"
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine app --port 8501
```

Private: `Library/media/final-release/`, `Library/media/final-training-opt/`, `Library/media/v11-pilot/`, `Library/media/global-eng-egypt/`, and `Library/media/blind-acceptance/`. Restore ETL v3, models, vision cache (157 images), and eval-2 letters from the Agent Store; do not re-ingest DYAR.


- [FINAL_RELEASE_REPORT.md](FINAL_RELEASE_REPORT.md)
- [MODEL_RESTORE_GUIDE.md](MODEL_RESTORE_GUIDE.md)
- [RELEASE_LIMITATIONS.md](RELEASE_LIMITATIONS.md)
- [USER_GUIDE_AR.md](USER_GUIDE_AR.md)
- [MODEL_CARD.md](MODEL_CARD.md)
- [BLIND_EVALUATION_PROCEDURE.md](BLIND_EVALUATION_PROCEDURE.md)
- [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md)
- [INTEGRATION.md](INTEGRATION.md)
