# Real extraction improvement report (Phase 6.5)

Measured on authorized development projects only. Training did not run.

## Excel / BOQ

**Root cause:** headers used Arabic tatweel; `بند` inside total labels captured the wrong column; catalog keys ignored description text; certificate rows were duplicated across interim and final files; IEEE floats from Excel were dropped; formulas were not independently evaluated.

**Fix:**

- Header fold (tatweel, harakat, alef, Eastern/Western digits) in `etl/textnorm.py`.
- Semantic layout roles in `etl/layout.py` (`كميه التعاقد`, `حالي`/`سابق`, material/labor, line total).
- `catalog_key` includes a description hash so items in family `other` stay distinct.
- Executed quantities collapsed to one observation per `(anon_id, catalog_key)`, preferring final certificates.
- Stored numeric cells convert through `Decimal(str(value))`. Formula cells stay `unknown`.
- Certificate total is qty×rate when every item line is independently numeric.

**Verification:** regression workbook in `tests/test_extraction_layouts.py` (kashida layout, catalog uniqueness, independent total 2.5×40, formula stays unknown). Real ETL v2 counts below.

**Limits:** 22/23 certificates still lack independently calculated totals because rates or quantities remain formulas. No payment/discount/variation columns exist. Catalog `match_status=unmatched` (543/543); family `other` is 336.

## Archives

**Root cause:** ZIP files were listed but not inspected as content.

**Fix:** `etl/archives.py` with path-traversal rejection, member/total size caps, compression-ratio cap, nested-archive limit 0, extract only under `$DYAR_ARTIFACT_ROOT/archives/<anon_id>/`.

**Verification:** unit tests for traversal reject and JPEG extract. Real extract: **31 JPEG**, 0 PDF/XLSX/TXT/CAD.

**Limits:** photos are not contracts or BOQs. They are not used as quantity labels.

## Project metadata

**Root cause:** no project-info TXT. Folder names are not features.

**Fix:** private owner template `project-metadata.json` (one row per development project). Values marked `unknown` / `value_kind=unknown`. Direct extract vs derived vs manual vs unknown is distinguished in that template.

**Limits:** property type, location, areas, floors, room counts remain unknown.

## 2D drawings

**Root cause:** pypdf vector path is implemented, but CAD PDFs fragment under `polygonize`; printed 1:N was treated as if it calibrated the page.

**Fix:** printed scale is `printed_ratio_unverified` and `complete=false` until written dimensions agree. Metres-per-point is not applied unless `scale.complete`. Polygons with area &lt; 200 pt² are dropped. Pages that still yield &gt; 40 polygons are rejected as non-rooms.

**Verification:** `tests/test_extraction_layouts.py` printed-scale patterns; drawing goldens still pass. Real recount: **11** development drawing files, **8** pages with printed-scale *candidates*, **0** complete scales, **0** rooms, **0** measured areas.

**Limits:** pypdf remains the default BSD backend. PyMuPDF stays AGPL-gated and unused. pypdfium2 is optional for raster only, not a vector replacement. No claim of accurate takeoff geometry.

## 3D design features

**Root cause:** 376 views were discovered; captions are empty; CPU token rules never fire; no annotation workflow executed; no remote API.

**Fix:** Arabic caption matching no longer depends on ASCII word boundaries. Annotation templates remain private.

**Verification:** synthetic caption test (`جبس بورد`). Real features: **0**.

**Limits:** automatic labels would need OCR, a reviewed annotation pass, or an authorized vision API. None of those ran.

## Historical prices

**Root cause:** rates exist; effective dates do not.

**Fix:** material and labor amounts stored separately from unit rates. Date kind stays unknown. Private `price-dates.json` (capped, no amounts).

**Limits:** 0 non-empty `price_date_original`. Strict as-of-date evaluation remains blocked.

## Provenance

ETL writes `etl/v2/` as the Phase 6.5 extract. Checkpoint Phase 7 recovery metrics remain in git reports at `747ad3e`. Private overlays and owner templates stay outside git.
