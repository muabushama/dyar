# Handoff — Phase 7D (local semantic vision)

## For the next agent

Stacked PRs: **#13** (7A/7A.1) → **#14** (7B CWICR) → **#16** (7C and 7D). Do not merge without owner approval. Do not call Gemini until `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` is set by the owner.

Measured default is still **`v1sel_v2qty`**. V3 is selectable; it does not beat V1 F1. Independent cert totals **3/23**. Phase 7D runs SmolVLM2-2.2B locally on CPU: 157 of 157 development renders, no remote call. It reads rooms well but does not improve item F1 (0.5703 to 0.5707), so it stays opt-in. Next blocker: an owner-reviewed canonical item mapping. See [VISION_LOCAL_MODEL_REPORT.md](VISION_LOCAL_MODEL_REPORT.md).

The paid alternative was never called: **`gemini-3.5-flash-lite`**, cap USD 1, estimate ~USD 0.013 for 18 images.

```bash
cd dyar-ai-engine
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v3 --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine mvp-evaluate
python -m dyar_ai_engine vision-compare
```

- [VISION_LOCAL_MODEL_REPORT.md](VISION_LOCAL_MODEL_REPORT.md)
- [BASELINE_COMPARISON.md](BASELINE_COMPARISON.md)
- [PROJECT_AWARE_PREDICTION_REPORT.md](PROJECT_AWARE_PREDICTION_REPORT.md)
- [VISION_PILOT_REQUIREMENTS.md](VISION_PILOT_REQUIREMENTS.md)
- [EXTERNAL_VS_DYAR_BASELINE.md](EXTERNAL_VS_DYAR_BASELINE.md)
