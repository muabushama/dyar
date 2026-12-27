# Phase 5 Stitch visual comparison (2026-12-25)

Stitch project `9430699551433759440`. App viewport 1440×900, light theme. Implementation PNGs live in this folder. Approved HTML: `design/stitch-quotes/html/`. Browser must ignore cached `/_next/static` chunks (`Page.reload` ignoreCache) — Next sets immutable cache headers in dev.

| QC | Compared | Material remaining differences |
| --- | --- | --- |
| D01 Overview | Yes vs `QC-D01.html` | Isolated fixture names (Cust tqc_…). DYAR chrome vs Stitch sample sidebar. Activity localized; dates `d MMM yyyy`. |
| D02 Requests list | Yes vs `QC-D02.html` | Missing Stitch “تاريخ الاعتماد الفني” column (not in list API). Actions column present. |
| D03 Request detail | Yes vs `QC-D03.html` | Compact back; searchable assignee; localized activity; BOQ metadata. |
| D04 Workspace sheet | Yes vs `QC-D04.html` | Grouped sheet + 13-col financial headers. Fixture has one `other` line vs Stitch 10-category sample. |
| D05 Financial summary | Partial | Button `الملخص المالي` on workspace; not a separate route. |
| D06 Restricted | Partial | Restricted table when costs+selling flags false. Not pixel-captured with a restricted session. |
| D07 Compare | Partial | Compare mode on workspace when sibling versions exist. Current fixture has one version. |
| D08 Quotations list | Yes vs `QC-D08.html` | Chip filters + Stitch columns. Search sits under chips (toolbar wrap). |
| D09 Editor | Partial | Draft quote uses compact editor fields, not captured this pass (QT-008). |
| D10 Quote detail | Yes vs `QC-D10.html` | Item table + scope/exclusions/terms readonly + comms/versions. Empty scope on fixture. |
| D13 Contracts list | Yes vs `QC-D13.html` | List columns match; Stitch 4-KPI strip not in contracts list API. |
| D15 Contract detail | Yes vs `QC-D15.html` | Dual amounts, handoff banner, sub-tabs, readonly fields (not disabled empty form). |
| D17–D18 Payments | Partial | Payment tab + unverified collection badge. Not a separate route. |
| D19 Addenda list | Yes vs `QC-D19.html` | KPI strip with EGP formatting + impact columns. |
| D21 Addendum detail | Yes vs `QC-D21.html` | Linked contract, reason, line table, impact KPIs, acceptance history. |
| D22 Handoff | Yes | Green banner on confirmed CNT-006. |
| M01–M02 / DARK | Not recaptured this pass | Prior PNGs remain. |

Payment readiness stays **unverified** until `payment_allocations`.
