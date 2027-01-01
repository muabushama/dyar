# Financial recovery report

Development projects only. The locked project was not read. Amounts, company names and cell text stay in the private run output. This file has counts and rules only.

## Definition (IS-1, unchanged)

A certificate total is independently supported only when every billable line has a numeric executed quantity and a numeric unit rate, and the total is the sum of quantity times rate. An explicit zero in either operand makes that line zero. Any other blank fails the whole certificate. A cached formula result is never an operand and never counts as support. The workbook footer is a check, not the source of the total.

Weaker levels are counted separately:

- `weaker_quantified_lines_only`: the footer gross can be recomputed, but at least one executed quantity is blank.
- `contract_only`: the sheet is a contract bill of quantities and has no executed quantity.
- `unsupported`: neither of the above.

## Certificate count

The stored extract treated 23 sheets as certificates. Six of those sheets are contract bills of quantities. One further contract sheet sits outside those 23.

| Count | Supported |
| --- | --- |
| Original extractor | 3 of 23 |
| Same extractor after the SUM fix | 3 of 23 |
| After this recovery, IS-1 | 11 of 23 |
| Weaker, quantified lines only | 6 of 23 |
| Contract only, inside the 23 | 6 of 23 |

The SUM fix refuses a total that drops an unresolved formula cell. On these workbooks it changed no certificate total, no price, and no executed quantity.

Of the 11 IS-1 sheets, 7 are derived: the line sum matches the footer, and the footer checks pass. The other 4 meet IS-1 but stay provisional: one sheet is titled as expected rather than issued, one is a payment request, one has a cumulative operand blank, and one has two lines whose value was typed as zero.

The three totals the original extractor already supported match the recovered period totals.

## Why the original extractor failed

Measured on the original extractor, development certificate files only. One sheet can have more than one cause.

| Cause | Sheets | Rows |
| --- | --- | --- |
| A text note read as a billable line | 18 | 19 |
| A payment or discount footer row read as a line | 11 | 50 |
| A real line with a blank executed quantity | 11 | 515, of which most are contract sheets with no executed column |
| A real line with both quantity and rate blank | 2 | 10 |

The recovery reader skips notes and footer rows. It does not fill a blank with zero.

## What was recovered

| Kind | Rows | Projects | Training-eligible rows | Training-eligible projects |
| --- | --- | --- | --- | --- |
| Certificate sheets | 24 | 8 | 7 | 4 |
| Line items | 2059 | 8 | 529 | 6 |
| Billed and contract rates | 1383 | 8 | 649 | 6 |
| Payments, counted once | 86 | 7 | 48 | 5 |
| Discounts, deductions, supervision | 10 | 6 | 4 | 3 |
| Contract values | 7 | 4 | 4 | 3 |
| Additional-work candidates | 145 | 7 | 0 | 0 |
| Certificate roll-forward | 6 | 2 | 0 | 0 |
| Cost relationships | 17 | 8 | 9 | 3 |
| Project roll-up | 8 | 8 | 3 | 3 |
| Planned instalments | 6 | 1 | 0 | 0 |
| Company cost list | 272 | not a project table | 0 | 0 |

Payments, discounts and balances are present in the certificate footers. A later cumulative certificate repeats the earlier payment list, so payments are taken from the latest certificate in each project. A repeated amount with no date stays provisional. A note that records a materials purchase is not treated as cash received. No receipt was seen, so even a dated payment is an amount typed on the certificate.

Cumulative certificates are not added together. The project total is the latest certificate. A partial sheet is not added to that total. One partial sheet repeats lines already in the main certificate.

Additional-work candidates are lines the company marked as new, or lines absent from the contract bill. No approval was found, so none is training-eligible.

The company cost list is one row per item, not one observation per project. The same template values are copied across workbooks. One item has conflicting values, and those values are left blank. The list is undated, so every row is provisional. It is kept apart from billed rates. Five small sheets whose header repeats the contracted-quantity title stay unresolved.

On one project, a second document prints the same contract totals and the same line values. That document was created from the same workbook, so it corroborates the reading and is not independent authorship. A planned instalment schedule on that project does not equal the contract total. Those instalments are planned, not paid.

## Contracted quantities

After the repeated-header fix, contracted quantities on the recovery sheets match the corrected extract, except three lines the extract does not emit. The fix changed contracted quantities only. Executed quantities, prices and certificate totals are unchanged.

## What the owner must supply

193 requests are in the private workbook. Priority 1 blocks a total:

- 27 blank executed quantities
- 39 lines whose cumulative value depends on a blank cell
- 2 lines valued at zero by hand, and 1 line whose value differs from quantity times rate
- 5 groups of payments that repeat the same amount with no date
- 1 sheet titled as expected, not issued
- 1 project with no certificate in the files

Also needed, and not invented here: missing earlier certificates, signed contract bills where none was found, payment dates, whether a materials purchase reduces the balance, and approval of price changes on work already done.

## Default evaluation

This work does not change prediction inputs. The default tables were not rebuilt. A development run on the unchanged v2 tables reproduced the reference: macro F1 0.5703, quantity WAPE 1.0071, quantity coverage 0.6498, comparable cost WAPE 11.3528. A second run on the unchanged v3 tables reproduced the v3 reference: macro F1 0.5703, quantity WAPE 0.3955, quantity coverage 0.6110, comparable cost WAPE 0.4164.

## How to rebuild

```bash
python -m dyar_ai_engine.finance_recovery --output DIR
```

The command reads only the development ids named in the holdout lock. It refuses to run when that lock is missing.

## Verified and inferred

Verified: the counts above, the footer checks, the match with the three original totals, the payment carry-forward, the partial-sheet overlap, and the unchanged v2 evaluation.

Inferred, not used as a label: a second document that matches the contract workbook is probably an export of that workbook. Template material and labour columns are a shared company list. Their ratio to the billed rate is not a margin.
