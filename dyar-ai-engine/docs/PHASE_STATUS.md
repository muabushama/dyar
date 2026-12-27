# Phase status

| Field | Value |
| --- | --- |
| Phase | **2** deterministic financial engine |
| Status | Complete on synthetic goldens (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Company financial records in git | **No** |
| Excel formula evaluation | **No** |
| Holdout targets unused | **Yes** |
| Model training | Not started |
| PR | Not opened |

## Acceptance (2)

- [x] Pure Python Decimal engine (quantities, rates, supply/install/lump/percent)
- [x] Variations, additional works, negative adjustments, returns, supervision, discounts
- [x] Previous certificates, actual payments, remaining balances
- [x] Explicit rounding policy; traces on every result
- [x] Double-count and cumulative-quantity guards
- [x] Reconcile against synthetic reviewed references (exact Decimal)
- [x] Incomplete records cannot be verified
- [x] Synthetic + accountant-reviewed golden *format* (SYNTHETIC numbers only)
- [x] `docs/FINANCIAL_ENGINE_REPORT.md`
- [x] Ambiguous rules documented as pending owner/accountant approval
- [ ] Real-certificate reconciliation (blocked: no synced dataset; defaults unsigned)

## Prior phases

0B–1 remain complete on synthetic corpora. Real Drive sync still blocked.

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md).
2. Accountant/owner approval of pending policy ids in [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md) before using the engine on real certificates.
