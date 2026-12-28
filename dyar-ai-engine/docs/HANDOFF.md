# Handoff — Phase 7A (project-aware estimation)

## For the next agent

The MVP still predicts BOQ Excel from inference PDFs. v2 adds document features, spec-aware selection, similar-project quantities, and LOPO vs the historical-median baseline. **Item F1 did not beat the baseline.** Quantity WAPE did on most development folds. **Phase 7 CatBoost LOPO did not run.** Holdout stays locked.

- Package: `dyar-ai-engine/` version 0.9.0
- Branch: `feature/dyar-ai-engine` (this work on `cursor/phase-7a-project-aware-4caf`)
- Do not edit `main`, ERP, Supabase, or Hostinger
- Do not unlock holdout
- Do not call remote vision without owner approval (`DYAR_GEMINI_API_KEY`)
- Do not generate 3D / 3ds Max (deferred)

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine mvp-experiment
python -m dyar_ai_engine mvp-evaluate
streamlit run src/dyar_ai_engine/ui/app.py
```

`train` without `--synthetic` is still blocked.

- [PROJECT_AWARE_PREDICTION_REPORT.md](PROJECT_AWARE_PREDICTION_REPORT.md)
- [REAL_MODEL_TRAINING_REPORT.md](REAL_MODEL_TRAINING_REPORT.md)
- [BASELINE_COMPARISON.md](BASELINE_COMPARISON.md)
- [VISION_PILOT_REQUIREMENTS.md](VISION_PILOT_REQUIREMENTS.md)
- [FIRST_REAL_PREDICTION_REPORT.md](FIRST_REAL_PREDICTION_REPORT.md)
