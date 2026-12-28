# Handoff — Phase 7A.1 (hybrid V3 accuracy recovery)

## For the next agent

Four selectable strategies were measured on the same eight development LOPO folds. **V3 did not beat V1 item F1.** Default CLI pipeline is **`v1sel_v2qty`** (V1 items + V2 quantities). V1, V2, and V3 remain flags. Independent certificate totals after re-ETL: **3/23**. Holdout stays locked. Remote vision not called.

- Package: `dyar-ai-engine/` version 0.9.1
- Branch: `cursor/phase-7a-project-aware-4caf` (PR #13). Base: `feature/dyar-ai-engine`
- Do not edit `main`, ERP, Supabase, or Hostinger
- Do not unlock holdout
- Do not call remote vision without owner approval
- Do not generate 3D / 3ds Max (deferred). Do **not** drop historical design-service BOQ lines for that reason
- Do not merge without owner approval
- Do not create a parallel PR for this work

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v3 --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine mvp-evaluate
streamlit run src/dyar_ai_engine/ui/app.py
```

`train` without `--synthetic` is still blocked.

- [PROJECT_AWARE_PREDICTION_REPORT.md](PROJECT_AWARE_PREDICTION_REPORT.md)
- [BASELINE_COMPARISON.md](BASELINE_COMPARISON.md)
- [VISION_PILOT_REQUIREMENTS.md](VISION_PILOT_REQUIREMENTS.md)
- [REAL_MODEL_TRAINING_REPORT.md](REAL_MODEL_TRAINING_REPORT.md)
