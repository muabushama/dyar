# Data schema (engine-local)

This is **not** the ERP Postgres schema. It is the Pydantic contract inside `dyar_ai_engine.schema`. Future mapping to `ai_runs`, `boq_versions`, and `boq_lines` in `docs/DYAR-ERD-v0.2.md` is deferred.

## Observation kinds

| Kind | Meaning |
| --- | --- |
| `measured` | Recovered from geometry, a scale-correct drawing, or an explicit source document |
| `predicted` | Model or heuristic output |
| `actual` | Authorized site/finance actual, never inferred |

Missing values stay `null`. Zero is only valid when the source recorded zero.

## Core models

### `Provenance`

- `kind`: measured / predicted / actual
- `source_uri`: required
- `recorded_at`, `recorder`
- `confidence`: optional, predicted only in practice (0–1)

### `QuantityRecord` / `MoneyRecord`

- `value` / `amount`: `Decimal | None`
- Float inputs are rejected
- Money currency default `EGP`

### Canonical tables (Phase 1)

Pydantic models in `dyar_ai_engine.schema.canonical`. JSON Schema: `src/dyar_ai_engine/schema/canonical.schema.json`. Filled extracts stay under `$DYAR_ARTIFACT_ROOT/etl/v1/` and are not committed.

| Table | Role |
| --- | --- |
| `projects` | Anonymous project, split, completeness |
| `documents` | File identity, role, hash |
| `drawing_pages` | PDF page boxes (Phase 3 takeoff is `CanonicalDrawing`, not this table) |
| `rooms` / `room_dimensions` / `openings` | Schedule geometry |
| `materials` / `design_features` | Finish notes with original + normalized text |
| `boq_catalog` | `family\|spec\|unit` keys (60x60 ≠ 30x30) |
| `contracted_quantities` | Pre-construction BOQ (`allocation` room / project_scope / unallocated) |
| `executed_quantities` | Post-construction certificate quantities |
| `price_history` / `variations` / `payment_certificates` / `payments` | Post-construction finance (Decimal presence) |

`ObservedDecimal.presence`: `present | zero | missing | unknown | na`. Empty is missing, never zero. `SourceRef` keeps document, page, worksheet, cell.

### Finance certificate JSON (Phase 2)

Structured input for `dyar_ai_engine.finance` (not the ERP ledger). Fields: contracted/executed lines (`supply_only`, `installation_only`, `supply_and_install`, `lump_sum`, `percentage_fee`), adjustments, previous certificates, payments, optional `reference` totals. See [FINANCIAL_ENGINE_REPORT.md](FINANCIAL_ENGINE_REPORT.md). Packaged goldens are SYNTHETIC only.

### Canonical drawing JSON (Phase 3)

Pydantic `CanonicalDrawing` in `dyar_ai_engine.drawing.types`. Filled geometry and overlay PNGs stay under `$DYAR_ARTIFACT_ROOT/drawings/` and are not committed.

| Field | Role |
| --- | --- |
| `coordinate_system` | PDF user space (`pt`) then world metres |
| `scale` | `meters_per_point` or incomplete/conflicting |
| `page_classes` | floor / ceiling / elevation / section / furniture / lighting / other |
| `rooms` | `space_key`, `polygon_m`, `wall_thickness_m`, `elevation_m`, walls, openings, evidence |
| `symbols` | Supported lighting/furniture tokens only |
| `quantities` | Measured drafts; missing stays `null` |
| `overlay_path` | Private PNG path; never git |

See [DRAWING_EXTRACTION_REPORT.md](DRAWING_EXTRACTION_REPORT.md). Packaged goldens are SYNTHETIC only.

### Canonical design vision JSON (Phase 4)

Pydantic `CanonicalDesignVision` in `dyar_ai_engine.vision.types`. Filled JSON and render PNGs stay under `$DYAR_ARTIFACT_ROOT/vision/` and are not committed.

| Field | Role |
| --- | --- |
| `rooms` / `views` | Room key, section, aHash, near-duplicate links |
| `features` | Family, appearance, uncertainty, evidence, review status |
| `spec_status` | `unverified` until manual verification against a spec URI |
| `in_contract_scope` | `null` unless a reviewer sets it; furniture stays unknown from vision |
| `remote_api` / `training` | Always false in this phase |
| `metrics` | Precision/recall vs golden when provided |

See [DESIGN_VISION_REPORT.md](DESIGN_VISION_REPORT.md). Packaged goldens are SYNTHETIC only.

### Quantity takeoff JSON (Phase 5)

Pydantic `TakeoffModel` / `QuantityResult` in `dyar_ai_engine.quantity.types`. Policy `dyar-qs-v1`. Filled traces stay under `$DYAR_ARTIFACT_ROOT/quantity/v1/`.

| Field | Role |
| --- | --- |
| `rooms[].polygon_m` / `walls` / `openings` | Verified geometry |
| `surfaces` | Listed finishes, coverage, wet height, lump flags |
| `policy.waste.rates` | Explicit purchasing waste only |
| `lines[].installed` / `purchasing` | Net vs buy; purchasing null if waste missing |
| `lines[].basis` | measured / calculated / historical / unknown |
| `depends_on` | Recalc graph for approved corrections |

See [QUANTITY_RULES_REPORT.md](QUANTITY_RULES_REPORT.md). Packaged goldens are SYNTHETIC only.

### Private price book (Phase 6)

SQLite file `$DYAR_ARTIFACT_ROOT/pricing/price_book.sqlite`. Never committed. Counts-only JSON under `$DYAR_ARTIFACT_ROOT/pricing/v1/`.

| Table | Role |
| --- | --- |
| `permitted_projects` | `anon_id`, `split`, `permitted`; holdout always denied |
| `price_entries` | Item/spec/brand/unit; `material_cost`, `labor_cost`, `selling_rate`, `contractual_rate` as TEXT Decimal; supplier, effective_date, currency, source, approval_status, optional `project_anon_id`, `equivalent_spec`, `stale_after_days` |
| `price_audit` | Append-only insert/extract/override/supersede with actor, source_uri, before/after JSON |

Pydantic `PriceEntry` / `QuoteRequest` / `PriceQuote` in `dyar_ai_engine.pricing.types`. Match kinds: `exact_approved`, `approved_equivalent`, `historical_comparable`, `unknown_manual`. See [PRICING_ENGINE_REPORT.md](PRICING_ENGINE_REPORT.md). Seed is SYNTHETIC only.

### Training rows (Phase 7)

Pydantic-free `FeatureRow` in `dyar_ai_engine.train.types`. Allowlisted inference-time columns only. Labels (`present`, `quantity`, `deviation`, `project_value`) are not features. `scoring_unit_rate` is evaluation-only. Filled matrices, joblib dumps, and fingerprints stay under `$DYAR_ARTIFACT_ROOT/train/v1/` and are not committed.

See [MODEL_TRAINING_REPORT.md](MODEL_TRAINING_REPORT.md).

### `DatasetManifest` (Phase 0B)

Private inventory written under `DYAR_ARTIFACT_ROOT/manifests/`. Schema version `1.0.0`. JSON Schema: `src/dyar_ai_engine/schema/dataset_manifest.schema.json`. Do not commit filled manifests.

### `DocumentRef`

- `document_id`, `original_name`, `mime_type`, optional `sha256`, `source_uri`

### `CatalogItem`

- `sku`, `description`, `unit`
- `match_status`: `matched | unmatched | synthetic`
- **No price fields**

### `BoqLineDraft`

- `line_id`, `project_code`, `room`, `description`, `unit`
- `quantity: Decimal | None`
- `product_sku` optional (null if unmatched)
- `measurement_basis` required
- `provenance` required

### `EngineRun`

- `part` must be one of the twelve `ENGINE_PARTS`
- `status`: planned / blocked / succeeded / failed

## Local SQLite

Table `artifact_index (id, kind, path, created_at)` indexes files under `DYAR_ARTIFACT_ROOT`. Blobs are not stored in SQLite. The Phase 6 price book is a **separate** file (`pricing/price_book.sqlite`), not the artifact index.

## Synthetic fixture columns

`tests/fixtures/synthetic/boq_lines.csv`: `line_id, project_code, room, description, unit, quantity, kind, measurement_basis, product_sku`

Empty `quantity` on `SYN-L03` is intentional.
