# Vision pilot requirements

Remote vision is **disabled** until the owner authorizes a paid call. No remote API was called in Phase 7A.1.

## Interface

`dyar_ai_engine.mvp.vision_providers`:

- `LocalHeuristicProvider` — OpenCV mean-BGR families (high uncertainty, review required). Model id: **`opencv-mean-bgr-v1`**.
- `DisabledGeminiProvider` — `DYAR_GEMINI_VISION_MODEL` (code default `gemini-2.0-flash`, **retired 2026-06-01**).
- `DisabledOpenAIProvider` — `DYAR_OPENAI_VISION_MODEL` (default `gpt-4o-mini`).

`DYAR_VISION_PROVIDER=local|gemini|openai`. Gemini/OpenAI adapters raise `RemoteVisionForbiddenError` and do not send bytes.

Structured fields: room type, visible floor/wall finish, ceiling features, moldings, gypsum candidates, lighting, wood, bathroom fixtures, furniture, source page, uncertainty, review. Hidden services, quantities, and brands are not inferred from appearance.

## Phase 7A.1 local pilot (authorized development project)

Private JSON: `$DYAR_ARTIFACT_ROOT/mvp/phase7a1/vision-pilot.json` (not git).

| Field | Measured |
| --- | --- |
| Project | development only (anon prefix in private JSON) |
| Source | one 3D design PDF |
| Pages opened | **8** (cap) |
| Embedded image sample size | **18** |
| Provider | local heuristic only |
| Remote API called | **false** |
| CUDA / VRAM | false / none (4 CPUs) |

Every observation has `uncertainty=high`, `review=true`, `invented_quantities/brands/hidden_works=false`. Many pages yield empty family lists; colour hits such as `paint` / `ceramic_tile` are candidates only.

### Manual verification

Open the same PDF pages. Confirm each listed family is actually visible. Reject brands, hidden MEP, and any quantity. Do not promote a colour family to a required BOQ line without a second source (text, measurement, or owner confirmation).

## Local hardware (this development VM)

- CPU count: 4
- CUDA: **false**
- VRAM: none

A local pretrained VLM (Qwen2-VL / LLaVA) is not practical here without a GPU. Colour heuristics remain the only local path.

## If an external API is authorized

Do **not** use the code default `gemini-2.0-flash` (retired). Last verified public paid-tier list prices:

| Identifier | Status (as of 2026-12) | Input / 1M tokens | Output / 1M tokens | Source |
| --- | --- | --- | --- | --- |
| `gemini-2.5-flash` | retired / redirected 2026-12-01 | USD **0.30** (text/image/video) | USD **2.50** (incl. thinking) | [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) archive 2026-08-13; lmprices last listing |
| `gemini-2.5-flash-lite` | last listed cost-efficient 2.5 | USD **0.10** | USD **0.40** | same family docs |
| `gpt-4o-mini` | OpenAI fallback in adapter | owner must re-check live OpenAI pricing before any call | | adapter only |

Rough unused estimate if 18 raster pages were sent to a Flash-class model at ~1.5k input tokens/page + 2k output: **well under USD 0.05**. This is an order-of-magnitude estimate, **not an invoice**, and **no call was made**.

Before any paid run the owner must set `DYAR_GEMINI_API_KEY` (or OpenAI), pick a **currently listed** model id, and accept that page rasters leave this machine. Interior design PDFs are confidential. Prefer a contractual API project, no training-opt-in, and a documented deletion window.

Environment variable: **`DYAR_GEMINI_API_KEY`**. Optional: `DYAR_GEMINI_VISION_MODEL=<current listed id>`.
