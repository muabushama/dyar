# Phase status

| Field | Value |
| --- | --- |
| Phase | **Finalization** development evaluation |
| Status | **MEASURED** — default `v1sel_median` on `etl/v3`; primary item-target rule `contracted`; later candidates not promoted; owner targets unmet |
| Data | v3 rebuilt; contracted table hash matches the frozen reference |
| Vision | cached semantic observations only; inference was not rerun |
| CWICR | still ingested |
| Holdout | sealed; blind evaluation not run |
| Canonical map | built, opt-in, not promoted; high-impact review pack private; uncertain mappings provisional |
| 3D generation | deferred |
| ERP / main | unchanged |

## Checklist

- [x] Integrate sealed sync, v3 ETL, quantities, finance recovery, canonical mapping, external data, estimator
- [x] Promote median quantities on the frozen quantity endpoint
- [x] Keep `v1sel_v2qty` selectable
- [x] Frozen LOPO on identical folds, both target rules
- [x] Primary item-target rule recorded as `contracted`; `contracted_or_billed` remains a sensitivity check
- [x] Record unavailable experiments D–F and I
- [x] Execute supervised experiment H on the official harness; not promoted
- [x] Keep retrieval/predictor off this branch after quantity and cost regression
- [x] Keep default `v1sel_median`; required F1 0.5724, quantity error 0.5356, cost error 0.6756
- [ ] Owner targets: precision 85%, recall 90%, F1 87%, quantity WAPE 15%, cost error 10%
- [ ] Owner-reviewed canonical item mapping
- [ ] Human check of visual finishes
- [ ] CatBoost if ≥20 independent projects
