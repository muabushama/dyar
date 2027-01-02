# Pricing engine report (Phase 6)

Independent, date-aware price lookup. **Not training. Not invented current-market rates. Not a confidential DYAR price book.**

Branch: `feature/dyar-ai-engine` only. Private SQLite under `$DYAR_ARTIFACT_ROOT/pricing/price_book.sqlite` (gitignored). Packaged seed is `SYNTHETIC` only. Counts-only summaries under `$DYAR_ARTIFACT_ROOT/pricing/v1/`.

The book is configurable and private. Cost and rate columns stay separate: never copy `selling_rate` into `contractual_rate`, and never treat selling as material or labor cost.

## Columns

| Field | Role |
| --- | --- |
| `item_code` | Catalog / BOQ key |
| `spec` | Written specification text |
| `brand` | Optional brand (synthetic marker in fixtures) |
| `unit` | Must match the quote request |
| `material_cost` | Supply / material cost (Decimal TEXT) |
| `labor_cost` | Install / labor cost (Decimal TEXT) |
| `selling_rate` | Commercial selling price — not a cost |
| `contractual_rate` | Contracted unit rate — not selling |
| `supplier` | Optional supplier |
| `effective_date` | Inclusive start; lookup uses `effective_date <= as_of` |
| `currency` | Default `EGP` |
| `source` | Provenance URI |
| `approval_status` | `draft` / `approved` / `superseded` |

IEEE-754 floats are rejected. Missing cost/rate cells stay `null` and are listed on the quote as `missing_fields`. Missing is never replaced with zero.

## Lookup modes

| Mode | `as_of` used |
| --- | --- |
| `new_project` | Request `as_of` (latest approved at that date) |
| `historical_eval` | `min(as_of, prediction_cutoff)` so future catalog rows are invisible |

Historical evaluation may only use information available at the prediction cutoff. New projects use the latest **approved** catalog prices at `as_of`. Draft rows are never current prices.

## Fallback chain

Quotes never invent a market rate. Order:

1. **`exact_approved`** — approved catalog row (`project_anon_id` null) with matching `item_code` + `unit`, effective on or before `as_of`.
2. **`approved_equivalent`** — approved catalog row whose `equivalent_spec` matches the request.
3. **`historical_comparable`** — approved extract from a **permitted, non-holdout** project. Flagged in notes: not a current market price.
4. **`unknown_manual`** — no match. `needs_manual=true`. All cost/rate fields null.

Stale: if `stale_after_days` is set and `effective_date + stale_after_days < as_of`, the quote is `stale=true`. Stale and unknown quotes do **not** fill finance lines.

## Historical extracts

`extract_historical_rate` requires `project_anon_id`, `approval_status=approved`, and a permitted development project. Holdout ids (`split=holdout` or `permitted=0`) raise `HoldoutPriceError` at insert and are excluded from historical fetch (JOIN on `permitted_projects`).

## Overrides and audit

`apply_override` requires `actor` and `source_uri`. The new row must be `approved`. Prior approved rows for the same `item_code` + `unit` + project scope are superseded. `price_audit` is append-only (`insert` / `extract` / `override` / `supersede`) with before/after JSON.

## Decimal finance attach

`apply_quotes_to_certificate` fills **missing** finance rates only:

| Finance pricing mode | Filled from |
| --- | --- |
| `supply_and_install` | `supply_rate ← material_cost`, `install_rate ← labor_cost` |
| `supply_only` | `unit_rate ← material_cost` |
| `installation_only` | `unit_rate ← labor_cost` |

Skipped when the quote is `unknown_manual` or `stale`. Selling and contractual rates are never copied onto certificate cost fields. Existing finance goldens are unchanged (attach is opt-in).

## Synthetic seed (not a DYAR list)

| Entry | Purpose |
| --- | --- |
| `TILE-60` / `TILE-30` | Exact vs equivalent porcelain-floor |
| `PAINT-INT` 2024-06-01 vs 2025-06-01 | Cutoff vs latest approved |
| `PAINT-INT` draft 2025-07-01 | Must not be used |
| `SKIRT-MDF` 2022-01-01, stale_after 180 | Stale flag |
| `WOOD-FLOOR` from `SYNTH-DEV-001` | Historical comparable |
| `SYNTH-HOLD-001` | Holdout, not permitted |

CLI `pricing --synthetic` prints match **counts** only (no EGP amounts).

## Rules that need owner approval

| Id | Question | Current default |
| --- | --- | --- |
| P-STALE-1 | Default stale window when unset? | Unset → not auto-stale |
| P-EQUIV-1 | Who may define `equivalent_spec`? | Seed/override actor; not inferred |
| P-HIST-1 | Age of historical comparables still usable? | Same stale_after_days as the extract |
| P-CUR-1 | Multi-currency conversion? | None; currency must match request default |

Engine-enforced without waiting: Decimal only; missing ≠ 0; never invent market prices; holdout extracts blocked; drafts unused; selling ≠ cost; parameterized SQL; sqlite file stays private.

## Egyptian book `egypt-v1`

Independent SQLite under `$DYAR_ARTIFACT_ROOT/pricing/egypt-v1.sqlite` (gitignored). Not the synthetic seed. Not a confidential DYAR selling list.

| Source | Used as | Currency | Notes |
| --- | --- | --- | --- |
| CAPMAS publication 72 retail parquet | `material_cost` only | EGP | Dated official retail. Never `selling_rate`. Annual change rates skipped. |
| DYAR `etl/v3/price_history.parquet` | `contractual_rate` historical comparable | EGP | Eight development projects. Holdout id skipped. Undated. Not current market. |
| MHUC 2026 bulletin PDF | listing | EGP | Stored; not copied into selling rates. |
| CWICR / Nigeria / other foreign catalogs | taxonomy only | AED/CAD/NGN | **Never converted to EGP.** |

Missing finishing families stay missing. Coverage is reported by family; gaps are not filled with zeros or FX.

## What was not available

No confidential DYAR price book was committed. Holdout prices are not permitted. Do not treat CAPMAS retail or historical comparables as approved current selling rates. Banner remains `مستخلص متوقع — غير معتمد للصرف`.
