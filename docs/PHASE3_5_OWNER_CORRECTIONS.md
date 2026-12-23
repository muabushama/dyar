# Phase 3.5 owner corrections

Branch: `feature/premium-ux-workflow-performance`

This round continues the existing CRM redesign. It does not restart it.

## What changed

- CRM navigation uses business labels: Overview, Customers, Sales Opportunities, Units, Follow-ups and Appointments, Advertising Campaigns, Reports and Analytics.
- Create/edit work happens in drawers with searchable selectors, date pickers, and sticky actions.
- Assigned sales employee, project manager, and campaign manager lists exclude root, synthetic, and ineligible accounts.
- Customer registration stores acquisition source and, when the source is a campaign, the campaign id.
- Opportunity actions use descriptive labels and hide preliminary-project creation when a project already exists.
- Preliminary project creation selects an existing customer, unit, opportunity, and manager. Contract value, cost, profit, progress, and deadline are not requested.
- Campaign detail pages separate unique customers from opportunities and label lifetime cost metrics.
- CRM overview is a daily work queue. Analytics is a separate filtered workspace.

## Migration

`server/migrations/010_crm_owner_corrections.sql` is prepared and **not applied**.

It adds:

- `customers.campaign_id`
- `ad_campaigns.description`
- `lead_follow_ups.follow_time`, `channel`, `assigned_user_id`

Apply only after owner approval:

```bash
npm run migrate --prefix server
```

The updated API will not start until `010` is applied.

## Out of scope

Historical profit corrections, synthetic-record cleanup, Phase 4 modules, accounting posting, and Hostinger deployment remain excluded.
