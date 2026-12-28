# Owner data requirements (sanitized)

Only information that **cannot** be recovered from authorized development files. Private completion templates are under `$DYAR_ARTIFACT_ROOT/owner-templates/` (not git).

| Missing item | Tasks | Mandatory? | Engineering substitute? | Owner form enough? | New company documents? |
| --- | --- | --- | --- | --- | --- |
| Project-info (type, location, indoor/outdoor/roof m², floors, room count, finishing scope) | B, C, E | Mandatory for E; indoor area mandatory for B/C if no drawing scale | Measured drawing takeoff **if** scale validates (it does not today) | Yes for metadata template | Prefer original project-info / survey sheets |
| Original contracted BOQ workbooks | A, B, F | Mandatory if certificates are not the contract | Certificate `كميه التعاقد` is a partial substitute | Template flags absence | Yes, if they exist in another store |
| Reviewed BOQ item mapping | A | Mandatory for item-code training | Lexical families are candidates only | Yes (`boq-mapping.json`) | Optional company code list |
| Price effective dates | D | Mandatory for as-of-date evaluation | None. Upload time is forbidden | Yes (`price-dates.json`) | Dated quotations / signed BOQ dates |
| Certificate net totals, payments, discounts, variations | E, F | Mandatory for financial reconciliation | Independent qty×rate only when every line is numeric (1/23 today) | Financial-rules template | Payment schedules / final certificates if they exist outside Drive |
| Material vs labor accounting policy | D, F | Optional until pricing models split cost | Extracted columns exist; policy does not | Yes (`financial-rules.json`) | Chart of accounts / QS policy |
| Verified drawing scale and room areas | B, C | Mandatory for takeoff | Printed 1:N is **not** enough | Engineering-measurements template | Dimensioned CAD/PDF with written sizes |
| Design-feature labels | A (finish detection), E (scope) | Optional | CPU captions failed (empty). Do not use a paid vision API unless approved | Manual annotation on private render extracts | Spec book if finishes are contractual |
| Holdout target workbook | Evaluation only | Mandatory later for Phase 7 eval | None | Do not send contents into training | Keep sealed until eval |

## Private templates written this run

- `project-metadata.json` — one development project per row; all area/type fields `unknown`
- `engineering-measurements.json` — indoor/outdoor/roof/scale/room count
- `boq-mapping.json` — 543 unmatched keys, family + normalized description, no amounts
- `price-dates.json` — capped undated rate keys, presence only
- `financial-rules.json` — discount, variation, payment, material/labor, netting
- `missing-original-boq.json` — development projects lacking a separate original BOQ file

Fill `value_kind` as `extracted` / `derived` / `manual` / `unknown`. Do not paste customer names or money amounts into git.

## Vision API (not used)

If the owner later authorizes a remote vision API:

- Method: page/render image → structured appearance tags only
- Benefit: captions are empty; rules cannot run
- Privacy: project interiors would leave the private tree
- Alternative: manual annotation of the 376 discovered views
- This run did **not** call a remote or paid API
