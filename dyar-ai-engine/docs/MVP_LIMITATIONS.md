# MVP limitations

| Limitation | Effect |
| --- | --- |
| Quantities are historical medians | Wrong for a different-sized project |
| Indoor/outdoor/roof area still missing | qty-per-area and most ML paths skipped |
| Printed 1:N scale unverified; 0 rooms | no measured takeoff |
| Vision colour candidates only | not contract finishes; remote API disabled (`DYAR_VISION_API_KEY` unused) |
| Rates undated | not current approved prices |
| 20/23 certificate nets still not independently calculated | many Excel functions still unsupported |
| Item set is “frequent in other projects” | extra and missing items vs a specific job |
| Layout knowledge leak | parsers saw all eight development layouts |
| Streamlit is local | no public preview (confidential files) |
| Holdout unused | not a final eval |

Owner actions that would improve the next run (optional, not blockers for generating a draft BOQ):

1. Indoor/outdoor areas or dimensioned drawings that calibrate
2. Approved current price book
3. Authorization if a remote vision API is wanted
4. Reviewed mapping for rare catalog keys
