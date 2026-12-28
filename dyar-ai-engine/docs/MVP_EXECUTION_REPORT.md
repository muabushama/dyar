# MVP execution report (Phase 6.6)

**Status: PARTIALLY WORKING MVP**

A real prediction ran from authorized development PDFs (no target certificate as input). Four Excel workbooks were written under `$DYAR_ARTIFACT_ROOT/mvp/<run_id>/`. Holdout stayed sealed. No synthetic substitute. No remote vision API. No ERP/`main` changes.

| Item | Result |
| --- | --- |
| Command | `python -m dyar_ai_engine mvp-experiment` |
| Training | **False** (historical retrieval / median baselines only) |
| Models trained | **none** |
| Predicted BOQ items | **137** |
| Excel files | Predicted BOQ, forecast certificate, calculation audit, comparison |
| Arithmetic | Independent Decimal totals match line qty×rate |
| Holdout | unused |

## Documents processed (development only)

- 8 development projects on disk; 1 locked holdout unused
- ETL after formula evaluation: 2121 contracted rows, 907 executed (collapsed), 543 catalog keys, 23 certificates
- Independent certificate totals: **3/23** present (was 1/23). Remainder still formula-unsupported or incomplete operands
- Experiment target: one complete development project with 2D + certificate (3D used when present)

## Information recovered

- Contracted quantities and unit rates from other development workbooks (formulas SUM/ROUND/IF/arithmetic evaluated when sheet-local)
- Item descriptions, units, families via existing taxonomy
- Material/labor amounts when independently numeric
- PDF text for scale *candidates* and room-name tokens; indoor area still missing
- Local OpenCV colour *candidates* only; not used as contract quantities

## Capabilities added

- `etl/safe_calc.py` sheet-local formula evaluator
- `predict` and `mvp-experiment` CLI
- Historical retrieval excluding the evaluation project and holdout
- Arabic Excel emitters with RTL and qty×rate formulas
- Four-screen Streamlit (`streamlit run src/dyar_ai_engine/ui/app.py`)

## What did not happen

- No ridge / RF / CatBoost fit (indoor area and labelled feature matrix still insufficient; CatBoost still gated at 20 projects)
- No verified drawing scale or measured rooms
- No authorized remote vision
- No invented payments, discounts, or price dates
