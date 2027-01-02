# External dataset augmentation report

Phase 7B on top of the Phase 7A MVP. DYAR development data was not replaced. Holdout sealed.

## Downloaded

- `DDC_CWICR_AR_DUBAI_Catalog.csv` (3.20 MiB, 6,671 rows)
- `DDC_CWICR_ENG_TORONTO_Catalog.csv` (2.09 MiB, 7,184 rows)

Canonical mapped records: **13,854** (named rows). Finishing-scope materials: **1,726**. Independent construction projects added: **0**. Geometry samples: **0**.

## Trained

RidgeClassifier + TF-IDF on CWICR finishing names that already mapped to a DYAR family. Artifact: `$DYAR_ARTIFACT_ROOT/external/family_ridge.joblib` (private). Not CatBoost. Not a vision model.

## DYAR catalog effect (543 keys)

| | Count |
| --- | --- |
| `other` before extra synonyms | 233 |
| `other` after 80 frequent CWICR phrases | 233 |
| `other` after ridge suggestion | 232 |
| Reclassified by ridge | **1** |

CWICR finishing text is mostly aluminum/ceiling-grid materials. It barely overlaps DYAR hashed interior-finishing descriptions.

## LOPO (same 8 development projects as 7A)

Macro v2 with external taxonomy loaded: precision 0.5838, recall 0.5186, F1 0.5426 — **unchanged** vs Phase 7A v2. Arithmetic OK. Elapsed 132 s.

**No item-selection improvement is claimed.**

## Limitations

- Zenodo sources unavailable from this network (403).
- CubiCasa/Hypersim excluded on license and size.
- No paired geometry+BOQ projects were invented.
- Foreign prices unused as Egyptian rates.
- MHUC page lists bulletin dates only.

CLI: `python -m dyar_ai_engine external-ingest --external-root <dir>` then `external-evaluate`.
