# DYAR Stitch CRM design references

Authoritative visual source: Google Stitch project **DYAR Enterprise CRM Design System** (`9430699551433759440`).

These files are local copies of the approved HTML and DESIGN.md. They contain fictional demonstration data and must not be copied into application records.

Individual screen screenshots were not available through MCP. Use the HTML files as the visual source of truth.

## Mapping

| Stitch screen | Screen ID | Application component |
| --- | --- | --- |
| 01 CRM Overview | `node_9408801997066412887` | `components/screens/crm/overview-panel.tsx` |
| 02 Customers Management | `node_10740736277686059902` | `components/screens/crm/customers-panel.tsx` |
| 03 Sales Opportunities | `node_14620365631750420854` | `components/screens/crm/leads-panel.tsx` |
| 04 Property Units | `node_3236649327786931369` | `components/screens/crm/units-panel.tsx` |
| 05 Follow-ups & Appointments | `node_17270900906938942660` | `components/screens/crm/follow-ups-panel.tsx` |
| 06 Advertising Campaigns | `node_10131717780817236470` | `components/screens/crm/campaigns-panel.tsx` |
| 07 Reports & Analytics | `node_11311262065053176798` | `components/screens/crm/analytics-panel.tsx` |
| 08 Create Customer Drawer | `node_16401713726953297893` | Customers create/edit drawer |
| 09 Create Opportunity Drawer | `node_5113606331370610145` | Leads create/edit drawer |
| 10 Create Unit Drawer | `node_1646239566178558832` | Units create/edit drawer |
| 11 Schedule Follow-Up Drawer | `node_5593639842482593439` | Follow-ups schedule/reschedule drawer |
| 12 Create Campaign Drawer | `node_12184829379887666574` | Campaigns create/edit drawer |
| 13 Create Preliminary Project Drawer | `node_6227798951149189001` | Leads preliminary-project drawer |
| 14 Customer Profile | `node_5511153913777551937` | `components/screens/crm-shell.tsx` profile tab |
| 15 Opportunity Detail | `node_8488737244263576249` | Leads detail drawer |
| 16 Unit Detail | `node_9433415068376784760` | Units detail drawer |
| 17 Campaign Detail | `node_9214709367460563491` | Campaigns detail view |
| 18 Advanced Filters | `node_5016927669286366295` | Analytics and customer filter toolbars |
| 19 Searchable Dropdowns | `node_12172695269370560871` | `components/ui/combobox.tsx` |
| 20 Calendar & Date Pickers | `node_6692782225470048817` | Date, month, and time pickers |
| 21 Confirmation Dialogs | `node_5420543277022563266` | `components/ui/dialog.tsx` |
| 22 Loading & Feedback States | `node_15268610534408773359` | Skeletons, empty, error, permission states |
| 01M–17M mobile | see `html/mobile/` | Same React components, responsive layouts |
| 23 Customer Workspace (multi-unit) | local HTML (Stitch generate unavailable) | `components/screens/crm/customer-workspace.tsx` |
| 24 Customer Workspace (single-unit) | local HTML (Stitch generate unavailable) | same workspace, one unit / one opportunity |
| 25 Customer Workspace skeleton | local HTML | layout-matched loaders for the workspace |

High-fidelity HTML exports:

- Desktop: `html/desktop/23-customer-workspace-multi.html`, `24-customer-workspace-single.html`, `25-customer-workspace-skeleton.html`
- Mobile RTL (390px): `html/mobile/23-customer-workspace-multi.html`, `24-customer-workspace-single.html`, `25-customer-workspace-skeleton.html`

Screen 14 (Customer Profile) is preserved. The workspace is an additional operational canvas, not a replacement of the 39 existing screens.

The existing DYAR sidebar and top bar are outside this mapping and remain unchanged.
