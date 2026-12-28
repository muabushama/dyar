# Handoff — Phase 6.6 (partially working estimation MVP)

## For the next agent

A vertical-slice MVP now emits predicted BOQ and forecast certificate Excel from inference PDFs. Historical retrieval ran on real development data. **Phase 7 LOPO training did not run.** Holdout stays locked.

- Package: `dyar-ai-engine/` version 0.8.0
- Branch: `feature/dyar-ai-engine` only
- Do not edit `main`, ERP, Supabase, or Hostinger
- Do not unlock holdout
- Do not call remote vision without owner approval
- Do not generate 3D / 3ds Max (deferred)

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine mvp-experiment
streamlit run src/dyar_ai_engine/ui/app.py
```

`train` without `--synthetic` is still blocked.

- [MVP_EXECUTION_REPORT.md](MVP_EXECUTION_REPORT.md)
- [FIRST_REAL_PREDICTION_REPORT.md](FIRST_REAL_PREDICTION_REPORT.md)
- [MVP_MODEL_EVALUATION.md](MVP_MODEL_EVALUATION.md)
- [MVP_LIMITATIONS.md](MVP_LIMITATIONS.md)
- [MVP_USER_GUIDE.md](MVP_USER_GUIDE.md)
