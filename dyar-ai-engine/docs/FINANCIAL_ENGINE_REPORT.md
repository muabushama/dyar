# Financial engine report (Phase 2)

Pure Python `Decimal` certificate arithmetic. **Not training. Not Excel. Not company books.**

Branch: `feature/dyar-ai-engine` only. Filled traces stay under `$DYAR_ARTIFACT_ROOT/finance/v1/`. Synthetic goldens in `src/dyar_ai_engine/finance/goldens/` are labelled `SYNTHETIC`.

## What it computes

| Input | Engine treatment |
| --- | --- |
| Contracted quantities × rates | `contracted_total` (separate from executed) |
| Executed quantities × rates | `executed_this_period` |
| Material / labor | `qty × supply_rate` and `qty × install_rate` when both exist |
| Unit rates | supply-only, installation-only, or composite `unit_rate` |
| Supply + install | split rates summed (composite ignored if both splits exist) |
| Lump-sum | `lump_amount` when qty is missing or 1; otherwise blocked |
| Percentage fees | `base × percent / 100` |
| Approved variations | added when `approved=true` |
| Additional works | added when `approved=true` |
| Negative adjustments | certificate deductions |
| Returns | certificate deductions |
| Supervision fees | certificate fee **or** percentage line, never both |
| Discounts | line-level and/or certificate-level |
| Previous certificates | stored as `previous_certificates_total`; **not** subtracted in `this_period` scope |
| Actual payments | summed |
| Remaining balance | `net_this_certificate − paid` |

Every computed amount has a `CalculationTrace` (`expression`, operands, steps, rounding, status). Incomplete inputs yield `amount=null` and `verified=false`. Missing is never replaced with zero.

## Rounding (default, pending approval)

- Quantum: `0.01` (piastres / fils-style 2 dp)
- Mode: `ROUND_HALF_UP`
- Apply to each line and adjustment **before** summing (`R-ROUND-1`)

## Double counting / cumulatives

- Duplicate `line_id` / `adjustment_id` / previous certificate id → error
- Supervision as both a percentage line and a certificate adjustment → error
- `quantity_scope=cumulative` requires `previous_quantity`; this period is the delta
- Unapproved variations/additional works are excluded from net and keep the record unverified
- Excel formulas and `openpyxl` data_only caches are **not** used

## Reconciliation

When a golden or reviewed JSON provides `reference.*` totals, the engine requires **exact** `Decimal` equality after quantization for:

- contracted total, executed this period, category totals
- deductions, net this certificate, paid, remaining balance

A mismatch or any incomplete contributor sets `verified=false`. `review_status=unreviewed` is never verified even if the arithmetic is internally consistent.

## Rules that need owner / accountant approval

These defaults are implemented so tests can prove arithmetic. They are **not** DYAR company policy until signed.

| Id | Question | Current default |
| --- | --- | --- |
| R-ROUND-1 | Round each line to 0.01 then sum, vs sum then round? HALF_UP vs HALF_EVEN? | Line-then-sum, HALF_UP |
| R-SCOPE-1 | Is a certificate a this-period statement or a cumulative statement that deducts previous nets? | `this_period`; previous is **not** deducted from net |
| R-FEE-1 | Supervision % of executed this period, of net-of-discount, of contracted, or of cumulative? | `executed_this_period` before certificate discount |
| R-SPLIT-1 | If both split rates and a composite rate exist, which wins? | Split rates; ignore composite |
| R-LUMP-1 | Lump-sum with qty ≠ 1: multiply, ignore qty, or block? | Block |
| R-DISC-1 | Certificate discount on executed works, on gross including extras, amount vs percent? | Amount (or % of executed) after line discounts |
| R-CUM-1 | Confirm cumulative qty must subtract previous qty | Delta; missing previous → incomplete |
| R-NEG-1 | Negative remaining (overpayment): error, clamp, or allow? | Allow and flag |
| R-TAX-1 | VAT, retention, stamp duty | **Not computed** |
| R-VAR-1 | Draft (unapproved) extras on the certificate | Excluded; record unverified |

Engine-enforced without waiting: Decimal only; missing ≠ 0; traces required; incomplete cannot be verified; no Excel formula eval; no double-count of ids/fees.

## What was not available

Real Drive certificates were not synced (no service-account secret). Rules were derived from:

1. Phase 0C/1 synthetic workbook headers already in this repo (`Qty`, `Rate`, `Discount`, `Total`, `Paid`)
2. Common Egyptian interior-finishing مستخلص layout (works, extras, deductions, fees, previous, payments)

Do **not** treat the defaults as verified against DYAR’s signed historical certificates. After owner setup, an accountant should re-run goldens against reviewed development (non-holdout) extracts **outside git**.

## Run

```bash
python -m dyar_ai_engine finance --synthetic
```

Stdout is status only (verified / incomplete / mismatch counts). Amounts are not printed. Traces write under `DYAR_ARTIFACT_ROOT`.

Holdout certificate **targets** are not opened. This engine consumes structured JSON, never Excel formula evaluation.
