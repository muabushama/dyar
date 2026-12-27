# Quantity rules report (Phase 5)

Versioned deterministic engineering takeoff. **Not training. Not invented waste. Not hidden service lengths.**

Branch: `feature/dyar-ai-engine` only. Policy id **`dyar-qs-v1`**. Filled traces under `$DYAR_ARTIFACT_ROOT/quantity/v1/`. Packaged goldens are `SYNTHETIC`.

Inputs: verified room geometry (polygons, walls, openings), listed design surfaces, explicit measurement policy. Outputs: installed vs purchasing quantities with formula traces, source refs, units, and a basis class.

## Work families and units

| Family | Typical unit | How it is computed |
| --- | --- | --- |
| demolition | m² | Floor polygon when `demolition=true` |
| masonry | m³ | `L × H × T` on walls with `count_structure=true` |
| plastering / painting | m² | Sum of `L × H` minus opening `W × H` |
| floor_finish | m² | Polygon area × coverage |
| wall_cladding | m² | Named wall net area × coverage |
| waterproofing | m² | Floor + `L × wet_height` minus wet openings |
| gypsum_board | m² | Ceiling polygon, or walls if targeted |
| skirting | lm | Wall lengths − door widths |
| decorative_molding | lm | Explicit measured length |
| doors / windows | count | Count of openings |
| electrical / lighting / plumbing | count | Explicit counts |
| carpentry | lump_sum | Only when `lump=true` |
| aluminum | lm | `2 × (W + H)` per window; kg only with `kg_per_lm` |
| hidden_service | lm | Always unknown unless measured (never invented) |

## Installed vs purchasing

- **Installed** = net measured/calculated quantity on the building.
- **Purchasing** = `installed × (1 + waste)` **only** when `policy.waste.rates[family]` is explicit.
- Missing waste → purchasing `null`. Explicit `0` is allowed and means no allowance.
- Counts and lump-sum copy installed to purchasing.

## Geometry cases

| Case | Engine treatment |
| --- | --- |
| Irregular polygons | Decimal shoelace; missing vertex → no area |
| Opening deductions | Deduct only when width **and** height exist; else net unknown (not deduct 0) |
| Different wall heights | Per-wall `height_m`; no room-average invention |
| Partial coverage | Multiply by listed coverage |
| Multiple finishes | Coverage summed per family |
| Shared walls | Masonry only if `count_structure=true`; finishes still per face |
| Roof / outdoor | `kind=roof_outdoor` never rolled into interior floor |
| Scope exclusions | Listed families (e.g. furniture) are not quantified |
| Approved corrections | Patch wall heights then recompute dependents |

## Basis classes

| Basis | Meaning |
| --- | --- |
| `directly_measured` | Counts, explicit molding length, lump carpentry |
| `deterministically_calculated` | Areas, volumes, skirting, frames, deducts |
| `historically_estimated` | Only if `policy.historical_factors` names the family |
| `unknown_needs_review` | Missing H/T/opening size, hidden services, no lump/factor |

## Synthetic golden (engineer-reviewed format)

Living 5×4 m, north wall 2.70 m, door 1.00×2.10, window 1.20×1.20. Bath 2×2 m, shared east wall not counted in masonry. Terrace 3×2 m outdoor.

| Line | Installed | Purchasing |
| --- | --- | --- |
| living.floor_finish | 20.00 m² | 21.00 (5% waste) |
| living.plastering / painting | 48.96 m² | paint 52.88 (8%); plaster null |
| living.masonry | 10.50 m³ | null |
| bath.masonry | 3.60 m³ (shared skipped) | null |
| bath.waterproofing | 16.96 m² | null |
| living.skirting | 17.00 lm | null |
| terrace.floor_finish | 6.00 m² outdoor | 6.30 |
| living.hidden_service | null | unknown |

North wall height correction 2.70 → 3.00 recomputes plastering to **50.46 m²**.

## Rules that need owner / engineer approval

Defaults exist so tests can prove arithmetic. They are **not** DYAR signed measurement policy until approved.

| Id | Question | Current default |
| --- | --- | --- |
| Q-OPEN-1 | Deduct every opening, or ignore small ones? | Deduct when W and H exist; missing H → unknown |
| Q-SHARE-1 | Party wall masonry once, 50/50, or per contract? | `count_structure` flag; finishes per face |
| Q-SKIRT-1 | Deduct door widths only? | Yes; windows not deducted |
| Q-PAINT-1 | Paint ceilings? | Walls only unless a ceiling paint surface is listed |
| Q-WP-1 | Default wet-wall height 1.80 m? | **No.** `wet_height_m` required |
| Q-ROUND-1 | 0.01 HALF_UP vs 3 dp for m³ | 0.01 HALF_UP per line |
| Q-PARTIAL-1 | Missing coverage = 1.00 or unknown? | 1.00 when the surface is listed |
| Q-ROOF-1 | Terrace as interior floor? | Never in interior rollup |
| Q-KG-1 | Default kg/lm for aluminum? | Only explicit `kg_per_lm` |
| Q-HIST-1 | Points-per-room historical priors? | Only named `historical_factors` |
| Q-LUMP-1 | Carpentry from millwork m²? | Lump only when flagged |

Engine-enforced without waiting: Decimal only; missing ≠ 0; never invent waste %; never invent hidden lengths; traces required; unreviewed / unverified geometry cannot verify.

## What was not available

Real Drive drawings were not synced. No signed DYAR bill-of-quantities measurement code was in git. Do not treat `dyar-qs-v1` defaults as company policy until an engineer signs the pending ids.
