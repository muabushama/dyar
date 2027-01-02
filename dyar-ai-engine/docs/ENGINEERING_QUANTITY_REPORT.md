# Engineering quantity report

Sanitized. No company names, client names, or certificate amounts.

Development measurement on 8 projects. The locked project was not opened. Item targets are unchanged: every listed item still counts, pending the owner's answer on blank or zero lines that were never billed.

## Repeated quantity headers

A contracted-quantity title repeated over several columns used to resolve to the last column. On the affected sheets that column held a cost, not a quantity. The sheet now decides: the column its own row formulas multiply, otherwise the only column that holds values, otherwise the quantity is unknown. The same rule applies to a repeated executed-quantity title.

`DYAR_ETL_REPEATED_HEADERS=last` regenerates the previous tables. Corrected tables are `etl/v3`. `DYAR_ETL_VERSION=v3` selects them. The default remains `v2`.

629 of 2,121 contracted rows changed, in 3 projects. Item identities and item F1 did not move.

## What "مقط" is

In 7 of the 8 projects the contracted quantity on these lines is 0 or 1, and the lines are accessories, cleaning, or repairs. That matches a lump sum. A few lines were billed above 1. In the eighth project the same reading holds for the main lines. The extreme errors came from reading a cost column as the quantity, not from the unit itself.

## Quantity error

Same folds, `etl/v3`. Macro quantity WAPE on scored items, and the same error with a missing prediction counted as zero.

| Strategy | Scored WAPE | Including missing | Coverage |
| --- | --- | --- | --- |
| `v1sel_v2qty` | 0.3955 | 0.5998 | 0.611 |
| `v1sel_median` | 0.3267 | 0.5491 | 0.611 |

Fair before/after on the same 341 items, excluding lump-sum and usually-1 items: old strategy on the old targets 0.650, fold range 0.380 to 1.012; `v1sel_v2qty` on corrected data 0.396, fold range 0.193 to 0.561. `v1sel_median` on those items is 0.328.

The median wins because the previous quantity rules, including the room-count rule, were worse than the training median. A drawing room count was offered as a replacement and rejected inside every training fold. It is not used.

`v1sel_median` is selectable. It is not the default.

## Drawings

The previous extractor produced no floor areas on these sheets. Written dimensions are now read from the CAD sheet, including numbers the PDF text layer glued together. Metres and millimetres are distinguished from the written values. A printed scale is not trusted. No labelled area was present, so floor, ceiling, wall and opening quantities stay unknown. Room labels were readable on 4 of 8 projects. Door and window marks were not present as text.

Sample values checked against the page text matched on the four projects inspected.

## Datasets

Private, versioned, 8 development projects. Contracted, previous, current and cumulative quantities are separate. 658 items have a contracted quantity. 194 items were billed with no contracted quantity; that class is not labelled as a variation. Lines with no quantity and no billing stay unresolved.
