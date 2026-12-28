# Real dataset before / after (Phase 6.5)

Checkpoint: `747ad3e` (Phase 7 recovery, training NO-GO).  
This run: extraction repair on the **same** development projects. Holdout lock **not** changed.

Counts are measured ETL/drawing outputs. No synthetic fill. No invented areas, prices, or dates.

| Metric | Checkpoint | After Phase 6.5 | What changed |
| --- | --- | --- | --- |
| Eligible complete development projects | 4 | 4 complete; **8** development projects remain usable for some tasks | Completeness rule unchanged. Partial projects are not discarded. |
| Executed BOQ rows | 1753 | **907** (236 present, 620 zero, 46 missing, 5 unknown) | Collapse of duplicate certificate lines. 1753 was over-count, not a loss of source rows. |
| Contracted quantity rows | 2 | **2121** (1375 present, 377 zero, 351 missing, 18 unknown) | Layout adapter reads `كميه التعاقد`. |
| Catalog rows | 7 | **543** unique keys (528 unique normalized descriptions) | Description hash in `catalog_key`. Not inflated with synthetic items. 336 still family `other`. |
| Reconstructed rooms | 95 | **0** retained | 95 were invalid fragments. Unverified geometry is not reported as rooms. |
| Scaled drawings (`complete`) | 0 | **0** | Printed 1:N remains a candidate. Dimension pairing incomplete. |
| Printed-scale candidate pages | not reported | **8** | Detection only. |
| Measured room areas | 0 | **0** | Scale not complete; mpp not applied. |
| Extracted design features | 0 | **0** | Empty captions; no vision API. |
| Verified price effective dates | 0 | **0** | No date column; dates not invented. |
| Extracted certificate totals | 0 / 21 | **1 / 23** present independently | qty×rate when every line is stored numeric. Remainder are formulas. |
| Price-history rows | 1626 | **4222** (3994 present amounts) | Includes material and labor split rows; still undated. |
| Reconciliation | 42 executed-only, 1 both | **907 both**, 166 contracted-only | Same items now have contracted and executed columns. |
| Design views discovered | 376 | 376 (unchanged discovery) | Feature extract still 0. |
| ZIP recovery | listed only | **31 JPEG** extracted privately | No extra BOQ/PDF/TXT. |
| Holdout target workbooks on disk | 0 | 0 | Unchanged. |
| Holdout rows in BOQ/price/cert tables | 0 | 0 | Unchanged. |
| Training | No | No | Unchanged. |

## Per-improvement notes

**Contracted quantities and catalog.** Source evidence: development certificate headers. Verification: layout unit test + ETL presence enums. Limit: 18 contracted unknown (non-numeric/formula); catalog not reviewed.

**Executed row count down.** Source evidence: multiple certificates per project. Verification: collapse prefers filenames containing `ختامي` / `final`. Limit: filename heuristic, not an accounting period table.

**Rooms down to zero.** Source evidence: polygonize over-fragmentation on real PDFs (trial produced &gt;100k fragments before the cap). Verification: drawing recount after cap. Limit: no validated architectural rooms.

**Certificate totals.** Source evidence: independent Decimal qty×rate. Verification: synthetic 2.5×40 fixture. Limit: 22 certificates still missing totals.

Do not read the catalog jump 7→543 as a readiness pass. Coverage of *reviewed* canonical codes is still 0.
