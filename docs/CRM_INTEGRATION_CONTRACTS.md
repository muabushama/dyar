# CRM integration contracts

Phase 3 does not implement engineering, procurement, inventory, or accounting modules. Shared tables are used only at the documented edges.

## Customer to project

- `POST /api/crm/leads/:id/initialize-project` creates a **preliminary** `projects` row (`commercial_status = preliminary`) with null contract/cost/profit/deadline.
- It does not set lead `contracted` or customer `actual`.
- Site surveys, drawing requests, BOQ, and quotations attach to that project before any contract.

## Confirmed contract

- `POST /api/crm/leads/:id/confirm-contract` is the only commercial conversion event.
- It inserts `lead_conversion_events` (unique per lead), sets lead `contracted`, sets `projects.commercial_status = contracted`, and sets `customers.first_converted_at` only on the first contract.
- Repeated confirms return the existing event. History is append-only.

## Site survey

- Requires a preliminary (or contracted) project because `site_surveys.project_id` is required.
- CRM inserts `site_surveys` and notifies `tech`. Engineering owns completion and `survey_schedule_history`.

## Technical office notification

- Drawing requests, preliminary projects, surveys, and contract confirms insert bilingual `notifications` with `module = 'tech'` or `sales`.

## Drawing requests

- Existing `POST /api/leads/:id/drawing-requests` remains. Revisions stay with the engineering module.

## Approved quotations

- `customer_quotes` / BOQ are out of CRM scope. CRM never writes quote amounts or contract lines.

## Project assignment

- Preliminary insert stores `manager_user_id`. `project_members` remains the engineering assignment table.

## Calendar reminders

- Follow-ups use `lead_follow_ups` states `scheduled | completed | cancelled` (overdue is derived). History is in `lead_follow_up_events`. Tasks module is unchanged.

## Future accounting

- Campaign `budget_amount` / `actual_spend` are CRM NUMERIC fields gated by `advertising.financials.*`. They are not journal entries.
