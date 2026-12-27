# Real dataset readiness (sanitized)

**NO-GO for actual Phase 7 training.**

The owner asked that models not be trained until this real-dataset readiness gate is reviewed and approved. This report stops at that gate.

| Gate | State |
| --- | --- |
| Authorized branch | `feature/dyar-ai-engine` at checkpoint `49cd734` plus this recovery commit |
| Drive credentials | Present |
| Drive ingest ready | **true** |
| Drive API connectivity | Verified, read-only, recursive listing + pagination |
| Real projects discovered | **9** |
| Development projects downloaded | **8** |
| Files downloaded | **36** of 37 (1 holdout XLSX sealed) |
| PDF / XLSX / ZIP downloaded | 22 / 12 / 2 |
| Complete eligible projects after seal | **4** development |
| Eligible training projects | **4** complete development projects, labels incomplete |
| Actual executed BOQ item records | **1753** |
| Actual contracted quantity records | **2** |
| BOQ catalog records | **7** |
| Engineering feature coverage | Drawing pages 322; reconstructed rooms 95; scaled drawings **0**; room areas **0** |
| Design feature coverage | 376 views; design features **0** |
| Missing data | Project-info TXT 9/9; 3D PDF missing on 4 projects; original BOQ missing on 8; price dates missing on 1626/1626; certificate totals missing on 21/21 |
| Financial reconciliation | 42 executed-only, 1 both; cached formulas untrusted |
| Holdout isolation | Locked; target workbook not downloaded; holdout rows unused |
| Training run | **No** |
| Synthetic fallback | **No** |

## Remaining blockers

1. Owner review and approval of this readiness gate has not happened.
2. Project metadata and indoor/outdoor area labels are missing.
3. Drawing scale and measured room geometry are missing.
4. 3D design features were not extracted.
5. Historical unit rates have no dates, so the price book cannot ingest them without inventing dates.
6. Contracted quantities and original BOQ coverage are too thin for supervised takeoff labels.
7. Certificate totals, payments, variations, discounts, and material/labor splits are unresolved.
8. Four development projects are incomplete.

Hardware on this VM is sufficient for later CPU training **after** the owner approves a labelled real corpus. Resources are not the blocker.

Do not treat synthetic Phase 7 metrics as company accuracy.
