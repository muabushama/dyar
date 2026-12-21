# Analytics specification

Do not use `monthly_chart` or `MONTHLY_CHART_12M` for real KPIs.

## Unique customers vs leads

- Lead conversion rate: distinct converted **leads** in an acquisition cohort / leads captured in that cohort.
- New actual customers: distinct `customers.id` with `first_converted_at` in range, attributed once via `first_conversion_lead_id`. Returning customers are not new acquisitions.
- Ambiguous phone matches in `legacy_lead_customer_map.ambiguous = true` are excluded from unique-customer KPIs until reviewed.

## Campaign

Join `customers.first_conversion_lead_id` → lead → `ad_campaigns`. Spend/CAC/ROI require `advertising.financials.read` and are not placed in `GET /api/state`.

## Inventory

On-hand = sum of posted `stock_movements` (table not created until a later migration). Until then, do not report stock value.

## Permissions

Reporting endpoints must `assertPermission` (`reports.read` vs `finance.reports.read` vs `finance.reports.export`).
