# Real pipeline validation (sanitized)

Phases 1–6 were executed against actual DYAR development files. Holdout target workbooks were not opened. No remote vision API was called. No synthetic fallback was used for these real-data checks.

| Phase | Component | Real-data status |
| --- | --- | --- |
| 1 | Dataset engineering / ETL | Ran. 9 projects, 32 documents, 1753 executed-quantity rows, 1626 price rows. Holdout targets unused. |
| 2 | Decimal financial engine | Ran on 25 real development lines with extracted quantities and rates. Result stayed **unverified**. Excel formulas were not evaluated. |
| 3 | 2D drawing extraction | 11 development 2D PDFs processed, 95 rooms reconstructed, 0 drawings with a complete scale, 0 rooms with recovered floor area. One PDF previously raised a pypdf limit error; extraction now records unreadable pages instead of aborting. |
| 4 | 3D design vision | 4 development renders processed locally, 376 views, **0** design features, `remote_api=false`. |
| 5 | Quantity rules | Ran on real reconstructed rooms. 6 lines, all incomplete because measured coverage/geometry was missing. Waste factors were not invented. |
| 6 | Pricing engine | 1626 development rates had **no** usable dates, so none were inserted. No market prices were invented. Holdout prices unused. |

## What worked

- Drive discovery, checksum-validated download, and private manifest generation
- Holdout lock before target workbook download
- Real audit and ETL on development files
- Local PDF drawing and render pipelines on company documents
- Finance and quantity engines accepting real extracted inputs without fabricating missing labels

## What did not produce training labels

- No project-info TXT metadata
- No recovered drawing scale or room areas
- No design-feature labels from renders
- No dated historical rates
- Almost no contracted BOQ quantities
- Certificate totals missing
- Quantity lines incomplete

Synthetic goldens remain software tests only. They are not company accuracy.

**Impact on training:** real labelled geometry, design features, dated prices, and complete contracted/executed pairs are not sufficient for Phase 7.
