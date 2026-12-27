# Phase status

| Field | Value |
| --- | --- |
| Phase | **6** independent pricing engine |
| Status | Complete on synthetic price book (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Confidential price book in git | **No** |
| Invented current market rates | **No** |
| Model training | Not started |
| PR | Not opened |

## Acceptance (6)

- [x] Configurable private SQLite price book (item, spec, brand, unit, costs/rates separate, supplier, effective date, currency, source, approval)
- [x] Extract verified historical rates from permitted projects only (holdout blocked)
- [x] Date-aware pricing; historical eval uses prediction cutoff only
- [x] New projects: latest approved catalog prices
- [x] Fallback: exact approved → approved equivalent → historical comparable → unknown manual
- [x] Do not invent current market prices; flag stale/missing
- [x] Approved overrides with append-only audit
- [x] Integrate with Decimal financial engine (material/labor → supply/install; skip stale/unknown)
- [x] `docs/PRICING_ENGINE_REPORT.md`
- [ ] Real DYAR price book (blocked: confidential; not in git; Drive not synced)

## Prior phases

0B–5 remain complete on synthetic corpora. Real Drive sync still blocked.

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md).
2. Pending QS policy ids in [QUANTITY_RULES_REPORT.md](QUANTITY_RULES_REPORT.md) need engineer approval.
3. Pending pricing ids in [PRICING_ENGINE_REPORT.md](PRICING_ENGINE_REPORT.md) need owner approval before a real book is loaded.
4. No real engineer-reviewed measurements or confidential price book in this environment.
5. Accountant/owner approval of pending finance policy ids before real certificates.
