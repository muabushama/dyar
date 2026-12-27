# Phase status

| Field | Value |
| --- | --- |
| Phase | **5** engineering quantity surveying |
| Status | Complete on synthetic goldens (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Real takeoff measurements in git | **No** |
| Invented waste / hidden lengths | **No** |
| Model training | Not started |
| PR | Not opened |

## Acceptance (5)

- [x] Versioned deterministic rules (`dyar-qs-v1`) from geometry + surfaces + policy
- [x] Families: demolition, masonry, plaster, paint, floor, cladding, waterproofing, gypsum, skirting, moldings, doors/windows, electrical, plumbing, lighting, carpentry, aluminum
- [x] Units m2, lm, m3, count, kg, lump-sum
- [x] Irregular polygons, opening deducts, per-wall heights, partial coverage, shared walls, roof/outdoor, exclusions
- [x] Installed vs purchasing; waste only when explicit
- [x] Basis: measured / calculated / historical / unknown
- [x] Formula traces and source refs
- [x] Recalculate dependents after approved corrections
- [x] Evaluate vs engineer-reviewed SYNTHETIC measurements
- [x] `docs/QUANTITY_RULES_REPORT.md`
- [ ] Real-project takeoff (blocked: no synced drawings; pending policy ids unsigned)

## Prior phases

0B–4 remain complete on synthetic corpora. Real Drive sync still blocked.

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md).
2. Pending QS policy ids in [QUANTITY_RULES_REPORT.md](QUANTITY_RULES_REPORT.md) need engineer approval.
3. No real engineer-reviewed measurements in this environment.
4. Accountant/owner approval of pending finance policy ids before real certificates.
