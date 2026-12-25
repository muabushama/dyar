# Quotations & Contracts design references

Stitch project: `9430699551433759440`. HTML retrieved via MCP `download_file`. Existing DYAR sidebar, navbar, Cairo, and Light/Dark/System theme are preserved (owner correction vs canvas sample chrome).

| Screen | Device | App route | Component | Verification |
| --- | --- | --- | --- | --- |
| QC-D01 Commercial Overview | Desktop 1440 | `/quotes` | `QuotesOverviewPanel` | Stitch HTML cached; DYAR chrome kept |
| QC-D02 Pricing Requests List | Desktop | `/quotes/requests` | `QuotesResourcePanel` | List + filters |
| QC-D03 Pricing Request Details | Desktop | `/quotes/requests/:id` | `PricingRequestDetail` | Cached HTML `design/stitch-quotes/html/desktop/QC-D03.html`; header + BOQ lock + assignment |
| QC-D04–D07 Pricing workspace / financial / restricted / compare | Desktop | `/quotes/pricing/:id` | `QuotesPricingPanel` | Financial columns gated |
| QC-D08–D12 Quotations list/editor/detail/approval/A4 | Desktop | `/quotes/quotations/:id` | `QuotationDetail` + PDF | Cached D09 editor; customer PDF has no costs |
| QC-D13–D16 Contracts | Desktop | `/quotes/contracts/:id` | `ContractDetail` | Cached D14/D16; confirm uses shared conversion |
| QC-D17–D18 Payment schedule / tracking | Desktop | same + stages | contract detail | `unverified` if no allocations |
| QC-D19–D21 Addenda | Desktop | `/quotes/addenda` | addenda panel | Does not overwrite signed contract |
| QC-D22 Handoff | Desktop | after confirm | success copy | |
| QC-D23–D31 Drawers / skeletons / empty / validation | Desktop | drawers | `Drawer` | |
| QC-M01–M31 | Mobile 390 | same routes | responsive shell | |
| QC-DARK-01–06, QC-DARK-M01 | Dark | theme | existing theme tokens | |

Owner corrections: RTL drawers opposite the sidebar; no invented tax/markup; no Stitch sample registration numbers on PDFs; financial permissions are not implied by module membership.
