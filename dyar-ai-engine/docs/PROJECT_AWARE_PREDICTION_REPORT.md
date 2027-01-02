# Project-aware prediction (Phase 7C)

**Not independent final accuracy evidence.** Parsers, taxonomy, and selectors were developed on the eight development projects. Each fold excluded the target certificate. Holdout sealed.

Selectable pipelines: `v1`, `v1sel_v2qty` (measured default), `v2`, `v3`. CWICR extra synonyms load at predict time when present; they are optional taxonomy, not extra projects.

## Hybrid V3 (7C)

Required set still starts from V1 frequent items, including historical design-service / shop-drawing lines (3D **generation** stays deferred).

Rare keys become **required** only with text-family evidence **and** a nearest-project hit (or text+vision together). Vision-only families are **optional review candidates**. Unsupported stays unused. Optional coverage is not counted as required recall.

## Document features in estimation

PDF/info text still drives `scope_families`, rooms, and labeled areas.

Local vision observations (page, evidence, uncertainty, review) populate `design_families`. Those families:

- Participate in similar-project retrieval (with text families).
- Promote matching rare catalog keys to **optional** (not a full historical dump).
- Become **required** only when corroborated by text scope.

Sensitivity probes on the development index (7C): **item selection changed**, **vision changed optional candidates**, **quantities changed**. Required family list of the frequent core still dominates.

## False negatives / positives (V3 required)

Largest missing families: `other`, electrical, porcelain, cladding, kitchen. Largest extras: `other`, electrical, ceramic/porcelain, kitchen. Hashed catalog keys still do not generalize. 199 missing lines had independent qty×rate (amounts stay in private artifacts).

## Financial ETL

Reprocessed authorized development workbooks. Independent certificate totals **3/23**. Macros and external links were not executed. Adding IFNA/ROUNDUP/ROUNDDOWN did not raise the 3/23 count: remaining gaps are incomplete line operands, not those function names.

## Workbooks

`$DYAR_ARTIFACT_ROOT/mvp/phase7c/` — `*_V3.xlsx`, `lopo.json`, `vision-pilot.json`, `formula-audit.json`. Not in git.
