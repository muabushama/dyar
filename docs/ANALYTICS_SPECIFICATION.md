# Analytics specification

Do not use `monthly_chart` or `MONTHLY_CHART_12M` for real KPIs.

## Unique customers vs leads

- Lead conversion rate: contracted leads **captured in the same window** / leads **captured in that window** (`GET /api/crm/analytics` → `leadConversionRate`). Numerator and denominator use one cohort.
- Period conversions: count of `lead_conversion_events.occurred_at` in range (`periodConversions`). This is separate from the cohort rate.
- Newly acquired customers: `customers.first_converted_at` in range (once per customer).
- Returning customers: `first_converted_at` before the range and lead or contract activity in range.
- Repeat inquiries: customers with 2+ leads. Repeat contracts: 2+ `lead_conversion_events`. Multiple projects: 2+ **contracted** projects. Preliminary projects are excluded from commercial metrics.
- Ambiguous phone matches in `legacy_lead_customer_map.ambiguous = true` are excluded from unique-customer KPIs until reviewed.

## Campaign

Join converting lead `campaign_id` captured at inquiry time. Spend/CPL/CAC require `advertising.financials.read`. Missing spend is omitted, never shown as zero. Not placed in `GET /api/state`.

## Inventory

On-hand = sum of posted `stock_movements` (table not created until a later migration). Until then, do not report stock value.

## Permissions

Reporting endpoints must `assertPermission` (`reports.read` vs `finance.reports.read` vs `finance.reports.export`).
