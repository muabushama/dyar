# Quotations & Contracts design references

Stitch project: `9430699551433759440`. HTML retrieved via MCP `download_file`. Existing DYAR sidebar, navbar, Cairo, and Light/Dark/System theme are preserved (owner correction vs canvas sample chrome).

Browser verification: 2026-12-25 on `http://localhost:3000` + API `4000`, isolated data, admin session. Viewport 1440 and mobile 390. Dark theme via in-app switcher.

| Screen | Device | App route | Component | Verification |
| --- | --- | --- | --- | --- |
| QC-D01 Commercial Overview | Desktop 1440 | `/quotes` | `QuotesOverviewPanel` | Browser: incoming BOQ banner, six KPIs, actions. HTML `design/stitch-quotes/html/desktop/QC-D01.html` |
| QC-D02 Pricing Requests List | Desktop | `/quotes/requests` | `QuotesResourcePanel` | Browser: filters + PRQ-006 list. Status labels Arabic after reload |
| QC-D03 Pricing Request Details | Desktop | `/quotes/requests/:id` | `PricingRequestDetail` | Cached HTML `QC-D03.html`; in-page detail (not UUID drawer) after cache bypass |
| QC-D04–D07 Pricing workspace | Desktop | `/quotes/pricing` | `QuotesPricingPanel` | Browser list PRQ-006 مكتمل; financial columns gated |
| QC-D08–D12 Quotations | Desktop | `/quotes/quotations/:id` | `QuotationDetail` + PDF | Browser QT-006 accepted: lock badge, lines, comms, decisions, prepare-contract. HTML `QC-D10.html` added |
| QC-D13–D16 Contracts | Desktop | `/quotes/contracts/:id` | `ContractDetail` | Browser CNT-006 dual amounts + confirm. HTML `QC-D15.html` added |
| QC-D17–D18 Payment schedule | Desktop | same + stages | contract detail | Stage `down` shown **غير موثّق** (`unverified`). No `payment_allocations` |
| QC-D19–D21 Addenda | Desktop | `/quotes/addenda` | addenda panel | Browser KPI strip + signed columns. HTML `QC-D19.html` / `QC-D21.html`. Addendum 1 accepted; KPIs use accepted/signed totals only |
| QC-D22 Handoff | Desktop | after confirm | success copy | Browser: CNT-006 **مؤكد**, green handoff banner |
| QC-D23–D31 Drawers | Desktop | create request/addendum | `Drawer` | Create addendum / pricing request drawers present |
| QC-M01 | Mobile 390 | `/quotes` | responsive shell | Browser screenshot `qc-m01-overview.png` (Temp) |
| QC-M02 | Mobile 390 | `/quotes/quotations` | cards | Browser card list vs table. HTML `QC-M02.html` |
| QC-DARK-01 | Dark | `/quotes/pricing` | theme tokens | Browser screenshot `qc-dark-01-pricing.png`. HTML `QC-DARK-01.html` |

Idle business GETs (overview, 5s settle): `/api/auth/me`, `/api/sync/config`, `/api/quotes/overview` only. `/api/sync/events` polling is the realtime channel, not a business list dump.

Owner corrections: RTL drawers opposite the sidebar; no invented tax/markup; no Stitch sample registration numbers on PDFs; financial permissions are not implied by module membership.

Not pixel-compared in this pass (cached HTML missing unless noted): QC-D05–D06, D11–D12, D18, D24–D31, QC-M03–M31, QC-DARK-02–06 / DARK-M01.
