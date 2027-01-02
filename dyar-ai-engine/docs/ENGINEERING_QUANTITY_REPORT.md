# Engineering quantity report

Sanitized. No company names, client names, or certificate amounts.

Development measurement on 8 projects. The locked project was not opened. Item targets are unchanged: every listed item still counts, pending the owner's answer on blank or zero lines that were never billed.

## Repeated quantity headers

A contracted-quantity title repeated over several columns used to resolve to the last column. On the affected sheets that column held a cost, not a quantity. The sheet now decides: the column its own row formulas multiply, otherwise the only column that holds values, otherwise the quantity is unknown. The same rule applies to a repeated executed-quantity title.

`DYAR_ETL_REPEATED_HEADERS=last` regenerates the previous tables. Corrected tables are `etl/v3`. `DYAR_ETL_VERSION=v3` selects them. The default remains `v2`.

629 of 2,121 contracted rows changed, in 3 projects. Item identities and item F1 did not move.

## Wider quantity audit

On the corrected tables, contracted quantities are integers except three values written with a decimal point. No comma decimals and no Arabic-Indic digits appeared, so the parser was left unchanged.

`م ط` and `مط` are the same linear-metre unit as `م.ط`, which already mapped to `lm`. They now map to `lm` as well. One description had been stored under both spellings, so the item count fell from 1,073 to 1,072 and item F1 moved from 0.5703 to 0.5706. Quantity WAPE did not move.

Blank units stay unknown: 64 catalogue items, 5 of them with a contracted quantity. The day-count unit is left as written. One count item has quantity 4.4; it was not rescaled. Large count quantities, up to 200 against a median of 3, were left as written.

The same item can appear on more than one sheet. The later present quantity is the one evaluation uses. On 41 items that later quantity differs from the first, 32 of them in one project, and 28 of those 32 later values come from the certificate sheet.

The executed table still keeps one row per item. Reconciliation reads the first row of each item, so keeping every certificate row there would make reconciliation depend on sheet order. The private dataset keeps every certificate row, with current, previous and cumulative separate.

## What "مقط" is

In 7 of the 8 projects the contracted quantity on these lines is 0 or 1, and the lines are accessories, cleaning, or repairs. That matches a lump sum. A few lines were billed above 1. In the eighth project the same reading holds for the main lines. The extreme errors came from reading a cost column as the quantity, not from the unit itself.

## Quantity error

Same folds, `etl/v3`. Macro quantity WAPE on scored items, and the same error with a missing prediction counted as zero.

| Strategy | Scored WAPE | Including missing | Coverage |
| --- | --- | --- | --- |
| `v1sel_v2qty` | 0.3955 | 0.5998 | 0.611 |
| `v1sel_median` | 0.3267 | 0.5491 | 0.611 |

`v1sel_median` cost WAPE is 0.3314, against 0.4165 for `v1sel_v2qty`. Per-unit scored WAPE for the median, averaged across folds: pcs 0.270, m2 0.339, lm 0.482, lump sum 0.000.

Fair before/after on the same 341 items, excluding lump-sum and usually-1 items: old strategy on the old targets 0.650, fold range 0.380 to 1.012; `v1sel_v2qty` on corrected data 0.396, fold range 0.193 to 0.561. `v1sel_median` on those items is 0.328.

The median wins because the previous quantity rules, including the room-count rule, were worse than the training median. A drawing room count was offered as a replacement and rejected inside every training fold. It is not used.

`v1sel_median` is selectable. It is not the default.

## Drawings

Written CAD sizes are now paired with nearby room labels when two lengths exist. A printed 1:N is a candidate only; it does not void a written dimension-to-vector scale. The CAD sheet is chosen by vectors and dimensions, not by filename order. Dense hatch is not polygonized. Swiss Dwellings compactness filters labelled grid cells.

After that pass, measured floor area and perimeter existed on 2 of 8 development projects. A later fallback uses written L×W when vector cells are unnamed; floor and perimeter now exist on **4 of 8**. Ceiling, wall, door, and window quantities stay missing: no written height and no opening labels. On frozen eval-2 arm D after that fallback, **28 of 690** predicted lines used a drawing quantity (floor families and skirting); the rest used the historical median. Historical fallback is not engineering success. Arm D quantity error is 0.5391 against 0.5398 for the retrieval-corrected default. Not promoted.

## Datasets

Private, versioned, 8 development projects. Contracted, previous, current and cumulative quantities are separate. 658 items have a contracted quantity. 193 items were billed with no contracted quantity; that class is not labelled as a variation. Lines with no quantity and no billing stay unresolved.
