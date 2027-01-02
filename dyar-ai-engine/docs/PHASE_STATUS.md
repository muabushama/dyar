# Phase status

| Field | Value |
| --- | --- |
| Phase | **V1.1 practical pilot** on isolated branch; freeze unchanged |
| Status | **CONDITIONAL INTERNAL PILOT** — V1.1 continues from `695c5ff`; freeze `v1sel_median` / `etl/v3` |
| Data | v3 rebuilt; contracted table hash matches the frozen reference |
| Vision | CPU SmolVLM2 on new designs via explicit action; cache-first, cancellable |
| Global engineering | ResPlan + GNI BIM extracted; Large-IFC embargoed; MLSTRUCT form-gated |
| Egyptian prices | independent `egypt-v1` book: CAPMAS EGP material_cost + DYAR development history; no FX |
| CWICR | still ingested |
| Holdout | opened once after freeze; see [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md) |
| Canonical map | built, opt-in, not promoted; high-impact review pack private; uncertain mappings provisional |
| 3D generation | deferred |
| ERP / main | unchanged; stack merged into `feature/dyar-ai-engine` only |

## Checklist

- [x] Integrate sealed sync, v3 ETL, quantities, finance recovery, canonical mapping, external data, estimator
- [x] Promote median quantities on the frozen quantity endpoint
- [x] Keep `v1sel_v2qty` selectable
- [x] Frozen LOPO on identical folds, both target rules
- [x] Primary item-target rule recorded as `contracted`; `contracted_or_billed` remains a sensitivity check
- [x] Record unavailable experiments D–F and I
- [x] Execute supervised experiment H on the official harness; not promoted
- [x] Keep retrieval/predictor off this branch after quantity and cost regression
- [x] Keep default `v1sel_median`; retrieval-corrected required F1 0.5724, quantity error 0.5398, cost error 0.6851
- [x] Final training pass: owner A–G scored; drawing floor 4/8; 28/690 engineering lines; private bundle persisted
- [x] Product freeze: inference, Streamlit, Excel, freeze manifest, blind procedure ready; CONDITIONAL INTERNAL PILOT
- [x] One-time blind evaluation of the locked ninth project; status remains CONDITIONAL INTERNAL PILOT
- [x] Integrate stacked PRs #13–#28 into `feature/dyar-ai-engine` (not `main`)
- [x] V1.1: local vision on new designs, engineer measurements, 51-candidate review, incremental dataset, correction labels
- [x] Licensed global engineering acquisition (ResPlan, GNI); Egyptian `egypt-v1` book; eval-2 A–F reported vs frozen baseline; D–F stay unavailable
- [ ] Owner targets: precision 85%, recall 90%, F1 87%, quantity WAPE 15%, cost error 10%
- [ ] Owner-reviewed canonical item mapping
- [ ] Human check of visual finishes
- [ ] CatBoost if ≥20 independent projects
