# Final release report

Sanitized. Standalone CPU product. No ERP, no paid services. Blind holdout scored once after freeze.

## Status

**CONDITIONAL INTERNAL PILOT**

The application, inference workflow, Excel outputs, correction history, and freeze are complete on the measured default `v1sel_median`. Owner aspirational accuracy targets are unmet. Geometry coverage is partial. Canonical mappings stay provisional. Internal pilot is supported with those limits. Do not treat a forecast certificate as an approved payment.

## Architecture actually used

- Item selection: V1 frequency on the eight-project retrieval index (`etl/v3`).
- Quantity and rate: historical medians (Decimal). Drawing engineering is an overlay, not the default.
- Money: Decimal scaled arithmetic; Excel formulas reopened and checked.
- Vision: saved semantic cache only. The app never starts long inference.
- CatBoost: gated.

## Datasets actually used

Eight development projects for fit. Ninth locked until the owner-authorized blind run. Eligible external text/geometry as documented in [EXTERNAL_DATA_CONTRIBUTION.md](EXTERNAL_DATA_CONTRIBUTION.md). Foreign rates were not converted to EGP.

## Measured accuracy (eval-2, contracted)

Retrieval-corrected default: required P 0.5701, R 0.5896, F1 0.5724, quantity error 0.5398, cost error 0.6851.

Previously published quantity 0.5356 / cost 0.6756 are not this runtime.

Drawing floor+perimeter: 4 of 8 projects. Drawing-derived lines on engineering overlay D: 28 of 690.

## Product surfaces

| Surface | Command |
| --- | --- |
| Estimate | `python -m dyar_ai_engine estimate --drawing … --design …` |
| Streamlit (loopback) | `python -m dyar_ai_engine app --port 8501` |
| Predict | `python -m dyar_ai_engine predict --pipeline v1sel_median` |
| Freeze check | `python -m dyar_ai_engine.evaluation blind-verify --manifest freeze.json` |

Inputs: project info TXT/PDF, one or more 2D PDFs, one or more 3D design PDFs, optional specs, optional approved price book. Target BOQ and actual certificate are refused as inputs.

Excel: `DYAR_BOQ.xlsx`, `DYAR_Forecast_Certificate.xlsx`, `DYAR_Calculation_Audit.xlsx`. Totals sum required priced rows only. Banner: مستخلص متوقع — غير معتمد للصرف.

## End-to-end on a development project

Authorized files only. Locked project excluded. Run `est-20270102T042642Z-ac53e7c06645` on fold `anon-351a`: 1 drawing PDF, 1 design PDF, default `v1sel_median` / `v3`, 91 required priced lines, Excel reopened with the forecast banner. Correction history recorded without training approval.

Streamlit new-project page (loopback): `Library/media/final-release/screenshots/streamlit-new-project.png`.

Owner test: `python -m dyar_ai_engine app --port 8501` on this machine. No public tunnel.

## Private artifacts

Agent Store `Library/media/final-release/` (hashes in `SHA256SUMS`): freeze.json, trained copies, owner-review workbooks, sample estimate outputs, screenshots. Training bundle remains in `Library/media/final-training-opt/`.

## Blind evaluation

Completed once after freeze. Required F1 0.5641, quantity error 0.5119, cost error 0.7482. Certificate reconciliation unsupported. Status remains **CONDITIONAL INTERNAL PILOT**. Report: [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md). Procedure: [BLIND_EVALUATION_PROCEDURE.md](BLIND_EVALUATION_PROCEDURE.md).

## Integration into `feature/dyar-ai-engine`

Do not merge automatically. Preserve history by merging the stack in order:

`#13 → #14 → #16 → #23 → #24 → #25 → #26 → this PR`

```bash
git fetch origin
git checkout feature/dyar-ai-engine
git merge --no-ff origin/cursor/final-product-release-2227
```

If GitHub stacking is used, merge from the bottom of the stack, or merge this PR after its parents. No main. No ERP. No Hostinger.

## Hardware

CPU, Python 3.12. See [MODEL_RESTORE_GUIDE.md](MODEL_RESTORE_GUIDE.md) and [RELEASE_LIMITATIONS.md](RELEASE_LIMITATIONS.md).
