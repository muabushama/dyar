# Real dataset readiness v2 (Phase 6.5)

**Complete Phase 7 training: NO-GO.**

Extraction quality improved on development files. Labels required for supervised training are still incomplete. Holdout stays locked. Synthetic fallback was not used.

| Gate | State |
| --- | --- |
| Branch | `feature/dyar-ai-engine` |
| Drive ingest | ready (read-only) |
| Holdout | locked; target workbook not downloaded; holdout unused in BOQ/price/cert extracts |
| Development projects downloaded | 8 |
| Complete eligible (all required roles) | 4 |
| Task-eligible (partial OK) | see below |
| Catalog (unreviewed keys) | 543 |
| Contracted qty present | 1375 |
| Executed qty present (collapsed) | 236 |
| Rooms / complete scales / room areas | 0 / 0 / 0 |
| Design features | 0 |
| Price dates | 0 |
| Independent certificate totals | 1 / 23 |
| Payments / variations / discounts | 0 |
| Training run | **No** |

## Per-task GO / NO-GO

### A. BOQ item detection training — **NO-GO**

543 unmatched catalog keys from real descriptions, 8 development projects. 336 keys remain family `other`. There is no owner-reviewed mapping to canonical item codes. LOPO on 8 projects with unmatched labels is not an authorized training start.

### B. Quantity prediction training — **NO-GO**

Contracted quantities recovered, but indoor/outdoor areas, room polygons, and verified scales are missing. Executed present counts are 236 after duplicate collapse. Geometry cannot supervise takeoff.

### C. Engineering quantity takeoff — **NO-GO**

0 complete scales, 0 retained rooms, 0 measured areas. Printed 1:N is not calibration.

### D. Historical price estimation — **NO-GO**

4222 rate rows, 0 verified effective dates. Strict as-of-date protocol cannot ingest them. Document dates were not invented.

### E. Final project value forecasting — **NO-GO**

Project metadata (areas, floors, scope) unknown. Certificate net totals missing on 22/23 records. No payments or discounts.

### F. Actual certificate reconciliation — **NO-GO**

907 catalog keys have both contracted and executed observations, which is a line-level improvement. Independent certificate **totals** exist for 1 of 23. Payments, variations, and discounts are absent. Accounting rules are unapproved.

### Complete Phase 7 training — **NO-GO**

Do not start `train` on this corpus.

## Task eligibility (projects, not rows)

A project missing one feature may still help another task **after** owner labels exist. Current development set:

| Task | Usable development projects now | Missing for GO |
| --- | --- | --- |
| A item detection | 8 with descriptions | reviewed mapping |
| B quantity models | 8 with contracted columns | areas, rooms, clean executed labels |
| C engineering takeoff | 0 with verified geometry | scale + rooms |
| D historical prices | 8 with rates | effective dates |
| E final value | 0 | metadata + net certificates |
| F reconciliation | 8 line-level; 0 reliable nets | totals + rules |

Hardware is sufficient for later CPU training **after** the owner supplies the missing labels. Hardware is not the blocker.

Do not treat synthetic Phase 7 metrics as company accuracy.
