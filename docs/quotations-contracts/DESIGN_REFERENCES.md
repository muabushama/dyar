# Quotations & Contracts design references

Stitch project: `9430699551433759440`. HTML retrieved via MCP `download_file`. Existing DYAR sidebar, navbar, Cairo, and Light/Dark/System theme are preserved (owner correction vs canvas sample chrome).

Browser verification: 2026-12-25, viewport 1440×900 light theme, ignoreCache reload. PNGs: `docs/quotations-contracts/review/`. Notes: `docs/quotations-contracts/review/COMPARISON.md`.

| Screen | Device | App route | Component | Verification |
| --- | --- | --- | --- | --- |
| QC-D01 Commercial Overview | Desktop 1440 | `/quotes` | `QuotesOverviewPanel` | Compared to `QC-D01.html`. Screenshot `QC-D01-impl.png`. Localized activity; EGP KPIs |
| QC-D02 Pricing Requests List | Desktop | `/quotes/requests` | `QuotesResourcePanel` | Compared to `QC-D02.html`. Screenshot `QC-D02-impl.png` |
| QC-D03 Pricing Request Details | Desktop | `/quotes/requests/:id` | `PricingRequestDetail` | Compared to `QC-D03.html`. Screenshot `QC-D03-impl.png` |
| QC-D04–D07 Pricing workspace | Desktop | `/quotes/pricing` | `QuotesPricingPanel` | Sheet `QC-D04-impl.png`. D05 summary button; D06 restricted branch; D07 compare when siblings exist |
| QC-D08–D12 Quotations | Desktop | `/quotes/quotations/:id` | `QuotationDetail` | List `QC-D08-impl.png`; accepted detail `QC-D10-impl.png`. D09 draft not recaptured |
| QC-D13–D16 Contracts | Desktop | `/quotes/contracts/:id` | `ContractDetail` | List `QC-D13-impl.png`; confirmed `QC-D15-impl.png` dual amounts + sub-tabs |
| QC-D17–D18 Payment schedule | Desktop | same + stages | contract detail | Payment tab; stages **غير موثّق** |
| QC-D19–D21 Addenda | Desktop | `/quotes/addenda` | addenda panel | `QC-D19-impl.png` / `QC-D21-impl.png` items + impact + history |
| QC-D22 Handoff | Desktop | after confirm | success copy | Green banner on CNT-006 |
| QC-D23–D31 Drawers | Desktop | create request/addendum | `Drawer` | Combobox + date field |
| QC-M01 | Mobile 390 | `/quotes` | responsive shell | Prior `qc-m01-overview.png` |
| QC-M02 | Mobile 390 | `/quotes/quotations` | cards | Prior `qc-m02-quotations.png` |
| QC-DARK-01 | Dark | `/quotes` | theme tokens | Prior `qc-dark-01-pricing.png` |

Idle business GETs (overview, 5s settle): `/api/auth/me`, `/api/sync/config`, `/api/quotes/overview` only. `/api/sync/events` polling is the realtime channel, not a business list dump.

Owner corrections: RTL drawers opposite the sidebar; no invented tax/markup; no Stitch sample registration numbers on PDFs; financial permissions are not implied by module membership.

Not pixel-compared in this pass (cached HTML missing unless noted): QC-D05–D06, D11–D12, D18, D24–D31, QC-M03–M31, QC-DARK-02–06 / DARK-M01.
