# Vision pilot requirements

Remote vision is **disabled** until the owner authorizes a paid call.

## Interface

`dyar_ai_engine.mvp.vision_providers`:

- `LocalHeuristicProvider` — OpenCV mean-BGR families (high uncertainty, review required).
- `DisabledGeminiProvider` — model id `DYAR_GEMINI_VISION_MODEL` (default `gemini-2.0-flash`; recommend `gemini-2.5-flash` if authorized).
- `DisabledOpenAIProvider` — `DYAR_OPENAI_VISION_MODEL` (default `gpt-4o-mini`).

`DYAR_VISION_PROVIDER=local|gemini|openai`. Gemini/OpenAI adapters raise `RemoteVisionForbiddenError` and do not send bytes.

Structured fields: room type, visible floor/wall finish, ceiling features, moldings, gypsum candidates, lighting, wood, bathroom fixtures, furniture, source page, uncertainty, review. Hidden services and brands are not inferred from appearance.

## Local hardware (this development VM)

- CPU count: 4
- CUDA: **false**
- VRAM: none

A local pretrained VLM (Qwen2-VL / LLaVA) is not practical here without a GPU. Colour heuristics remain the only local path.

## If an external API is authorized

Recommended: **Google Gemini 2.5 Flash** (`gemini-2.5-flash`) for image understanding (not image generation).

- Environment variable: **`DYAR_GEMINI_API_KEY`**
- Optional: `DYAR_GEMINI_VISION_MODEL=gemini-2.5-flash`
- Pilot sample: one authorized development design PDF, **≤8 pages** (already the local page cap).

Verified paid-tier list prices from [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) (archive snapshot 2026-08-13):

- Input: **USD 0.30 / 1M tokens** (text/image/video)
- Output (incl. thinking): **USD 2.50 / 1M tokens**

Rough pilot: 8 page images ≈ 8×1.5k input tokens + 2k output ≈ **under USD 0.02**. Eight development PDFs at the same cap ≈ **under USD 0.20**. These are order-of-magnitude estimates, not invoices.

**Privacy:** page rasters would leave this machine and be processed by Google. Interior design PDFs are confidential. Prefer a contractual API project, no training-opt-in, and a documented deletion window.

OpenAI Vision alternative: `DYAR_OPENAI_API_KEY` + `gpt-4o-mini`. Same disablement until approved.

No paid call was made in this phase.
