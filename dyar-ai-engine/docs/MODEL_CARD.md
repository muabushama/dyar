# Model card — DYAR AI engine default

Sanitized. Isolated CPU engine. No ERP integration.

## Default

- **Name:** `v1sel_median`
- **Task:** pre-construction BOQ item selection, quantity, and historical unit rate
- **Kind:** historical retrieval (deterministic medians). Not a neural network.
- **ETL:** `v3`
- **Protocol:** `eval-2`
- **Primary target rule:** `contracted`
- **Device:** CPU
- **Money:** Decimal; no float commercial totals

## Training data for the default

Eight development projects. The ninth project was locked during training and opened once after freeze for owner-authorized blind scoring; it was not used to fit. Blank or zero contracted rows that were never billed are unused template lines and are not retrieval evidence of contracted work.

## Out of scope for the default

- Supervised item selection (`sup_median`)
- Canonical identity merges (owner review pending)
- Drawing-derived quantities (`v1sel_median_eng`)
- External wall-to-floor factors
- CatBoost (gated: fewer than 20 independent projects)
- Retraining on the holdout
- Foreign selling prices
- Approved payment certificates

## Development metrics (retrieval-corrected runtime)

Required precision 0.5701, recall 0.5896, F1 0.5724. All-target quantity error 0.5398. Comparable cost error 0.6851. Owner targets (85 / 90 / 87 F1, 15% qty, 10% cost) are unmet.

Blind holdout (after freeze, not used to fit): precision 0.4731, recall 0.6984, F1 0.5641, quantity error 0.5119, comparable cost error 0.7482. Certificate reconciliation unsupported. [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md).

Previously published quantity 0.5356 and cost 0.6756 were measured before unused-template exclusion. They are not this runtime.

## Risks

- Eight projects. Worst-project required F1 is the fold `anon-3ff6`.
- Undated historical rates are not current market prices.
- Forecast certificates are contractual projections, banner: مستخلص متوقع — غير معتمد للصرف.
- Layout-parser knowledge leakage is disclosed on the harness.

## How to run

```bash
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine app --port 8501
python -m dyar_ai_engine.evaluation run --experiment v1sel_median --train-version v3 --target-version v3
```

Loopback only. Restore: [MODEL_RESTORE_GUIDE.md](MODEL_RESTORE_GUIDE.md). Limitations: [RELEASE_LIMITATIONS.md](RELEASE_LIMITATIONS.md).

## Release status

**CONDITIONAL INTERNAL PILOT.** Not autonomous commercial accuracy.
