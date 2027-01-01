# Vision pilot requirements (Phase 7C)

> Phase 7D replaced this pilot with a free local model: [VISION_LOCAL_MODEL_REPORT.md](VISION_LOCAL_MODEL_REPORT.md). It also found that many of the 18 images below were page decoration, not renders.

Remote vision is **disabled** until the owner authorizes company-document processing and a budget. **No remote API was called.**

## Local path (ran)

| Field | Measured |
| --- | --- |
| Images | **18** |
| Pages opened | **8** (cap) |
| Provider | `opencv-mean-bgr-v1` |
| Remote API | false |
| CUDA | false |

Structured fields on each observation: room type, floor/wall finish, moldings, wall panels, gypsum, ceiling, lighting, doors/windows, bathroom fixtures, furniture, kitchen cabinetry, written dimensions, visible specs, families, source document, page, evidence, uncertainty, review. Hidden works, quantities, and brands are forbidden.

Manual check: open the same PDF pages; keep `review=true`; reject brands/MEP/quantities.

## Prepared Gemini configuration (not executed)

| Item | Value |
| --- | --- |
| Proposed model | **`gemini-3.5-flash-lite`** (current Gemini API listing; multimodal) |
| Secret | `DYAR_GEMINI_API_KEY` |
| Enable flags | `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` **and** `DYAR_VISION_PROVIDER=gemini` |
| Max images | 20 |
| Max requests | 20 |
| Retries | 2 |
| Spend cap | **USD 1.00** |
| Cache | `$DYAR_ARTIFACT_ROOT/mvp/vision-cache/<sha256>.json` |
| Pricing (paid, official 2026-12 docs) | input **USD 0.30 / 1M**; output **USD 2.50 / 1M** (thinking included) |
| Estimate for 18 images | ~5044 input + 4500 output tokens ≈ **USD 0.0128** (not an invoice) |
| Schema | JSON object in `vision_gemini.STRUCTURED_SCHEMA` (invented_*=false required) |

`gemini-2.0-flash` is retired and is no longer the adapter default.

Privacy: rasters would leave this machine. Public paid-tier table for this model lists “Used to improve our products = No”. Prefer a contractual project, no training opt-in, and a deletion window.

Do not set `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved` without an explicit owner message that names the budget and the development project.
