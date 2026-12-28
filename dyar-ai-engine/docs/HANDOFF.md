# Handoff — Phase 7B (external catalogs, restacked on 7A.1)

## For the next agent

Four selectable strategies were measured in 7A.1. **V3 did not beat V1 item F1.** Default CLI pipeline is **`v1sel_v2qty`**. 7B ingested **CWICR AR/EN catalogs only** (names/units). Zenodo was 403. CubiCasa is NC. **Measured item F1 did not change from CWICR.** Independent certificate totals: **3/23**. Holdout stays locked. Remote vision not called.

- Package: `dyar-ai-engine/` version 0.9.1
- Stack: PR #13 (`cursor/phase-7a-project-aware-4caf`) then this PR #14 (`cursor/phase-7b-external-data-4caf`)
- External files live in `DYAR_EXTERNAL_ROOT` (outside git)
- Do not convert AED/CAD to EGP
- Do not drop historical design-service BOQ lines because 3D generation is deferred
- Do not unlock holdout / train CatBoost / call paid vision
- Do not merge without owner approval

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v3 --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine external-ingest --external-root "$env:DYAR_EXTERNAL_ROOT"
python -m dyar_ai_engine external-evaluate
python -m dyar_ai_engine mvp-evaluate
```

- [EXTERNAL_DATASET_REGISTRY.md](EXTERNAL_DATASET_REGISTRY.md)
- [EXTERNAL_DATASET_LICENSE_AUDIT.md](EXTERNAL_DATASET_LICENSE_AUDIT.md)
- [EXTERNAL_DATASET_AUGMENTATION_REPORT.md](EXTERNAL_DATASET_AUGMENTATION_REPORT.md)
- [EXTERNAL_VS_DYAR_BASELINE.md](EXTERNAL_VS_DYAR_BASELINE.md)
- [PROJECT_AWARE_PREDICTION_REPORT.md](PROJECT_AWARE_PREDICTION_REPORT.md)
- [BASELINE_COMPARISON.md](BASELINE_COMPARISON.md)
- [VISION_PILOT_REQUIREMENTS.md](VISION_PILOT_REQUIREMENTS.md)
