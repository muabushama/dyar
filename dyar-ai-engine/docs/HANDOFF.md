# Handoff — Phase 7C (hybrid recovery + vision pilot)

## For the next agent

Stacked PRs: **#13** (7A/7A.1) → **#14** (7B CWICR) → **this 7C branch**. Do not merge without owner approval. Do not call Gemini until `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` is set by the owner.

Measured default is still **`v1sel_v2qty`**. V3 is selectable; it does not beat V1 F1. Independent cert totals **3/23**. Local vision: 18 images, no remote call. Proposed paid model: **`gemini-3.5-flash-lite`**, cap USD 1, estimate ~USD 0.013 for 18 images.

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v3 --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine mvp-evaluate
```

- [BASELINE_COMPARISON.md](BASELINE_COMPARISON.md)
- [PROJECT_AWARE_PREDICTION_REPORT.md](PROJECT_AWARE_PREDICTION_REPORT.md)
- [VISION_PILOT_REQUIREMENTS.md](VISION_PILOT_REQUIREMENTS.md)
- [EXTERNAL_VS_DYAR_BASELINE.md](EXTERNAL_VS_DYAR_BASELINE.md)
