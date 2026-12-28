# Real-data root-cause analysis (Phase 6.5)

Sanitized. No customer names, paths, or financial values. Holdout targets were not opened.

Classes:

- **A** genuinely absent from authorized development sources
- **B** present, extraction failed
- **C** present, classification failed
- **D** extracted then rejected by normalization
- **E** extracted then lost in ETL
- **F** needs engineering or accounting approval
- **G** capability not actually implemented

| Missing or weak field | Class | Evidence (development only) |
| --- | --- | --- |
| Project-info TXT on all 9 folders | **A** | Recursive listing: 0 `.txt` / `.docx` project-info files. ZIP members are JPEG only. |
| Indoor / outdoor / roof area labels | **A** + **G** | No project-info tables. Indoor/outdoor words appear in some workbook titles only; not measured labels. Geometry pipeline did not produce verified m². |
| Property type, floors, finishing scope | **A** | Not in extractable title blocks as structured fields. Folder names are identity-bearing and are not used as features. |
| Contracted quantities (checkpoint: 2) | **B** | All 24 development certificate sheets contain `كميه التعاقد`. Prior parser missed kashida headers (`بيـــــــــــان الاعــمـــال`) and treated the total column as the description. |
| Catalog rows (checkpoint: 7) | **D** | Family-only `catalog_key` collapsed distinct descriptions (paint, electrical, plumbing) into one key per family. |
| Executed BOQ 1753 vs unique items | **E** | Interim and final certificates repeated the same lines. Prior ETL counted every certificate row as a training observation. |
| Certificate totals (checkpoint: 0/21) | **B** + **G** | Line totals and many rates are Excel formulas (`data_only=False`). Independent qty×rate totals are written only when every item line has stored numeric qty and rate. Cached formula values are not trusted. Result after repair: **1/23** independently calculated totals. |
| Payments, discounts, variations | **A** | Header scan of development workbooks: no discount / payment / variation columns. ZIP archives contain no financial files. |
| Material / labor split | **B** then **F** | Headers `تكلفه خامه` and `تكلفه مصنعيه و عماله` exist. Rows are stored as separate price-history keys (`…\|material`, `…\|labor`). Accounting still must approve whether those are contractual splits. |
| Price effective dates (1626 then 4220) | **A** | No date column on certificate sheets. Drive upload time is not used. Document dates were not treated as rate effective dates. |
| Original contracted BOQ files | **A** | Certificates carry contracted-qty columns; separate original BOQ workbooks are still missing on development projects. |
| Scaled drawings / room areas (checkpoint: 0) | **B** + **G** | Printed `1:40` / `1:50` tokens exist on some pages. Written dimension-to-vector pairing did not complete. Printed scale is a candidate only (`complete=false`). Unverified metres-per-point is not applied. |
| 95 reconstructed rooms | **B** | Axis-aligned / `polygonize` on CAD-like PDFs produced title-block, furniture, and border fragments. After min-area + 40-room-per-page cap: **0** rooms retained. |
| Design features (376 views, 0 features) | **G** + **A** | Image extraction runs. Captions on real renders are empty. CPU rules need caption text. No remote vision API. No owner annotation pass. |
| TXT/DOCX/CAD inside ZIPs | **A** | Two development ZIPs; safe extract yielded **31 JPEG** members only. No nested archives, PDF, XLSX, or TXT. |

## Holdout

Lock file unchanged: completeness + max sha256 anonymous id, `target_values_used=false`. Development ETL tables have **0** holdout certificate/BOQ rows. Holdout drawing pages remain listed (non-target). Holdout XLSX stays sealed.

## Parser vs source

Do not treat “parser returned empty” as “source empty.” Contracted qty, description columns, material/labor headers, and printed scale tokens were in the files. Dates, payments, discounts, project-info TXT, and original BOQs were not.
