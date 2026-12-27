# Phase 5 API and permissions

Base: `/api/quotes/*`. Schema guard: `012_quotations_contracts` (requires `011`). Missing 012 returns 503 for this module only.

Read: `pricing.read`, `quotations.read`, `contracts.read`.

Mutations: `pricing.manage`, `quotations.manage`, `quotations.send`, `contracts.manage`.

Approvals: `pricing.approve`, `quotations.approve`, `contracts.approve`.

Financial (never from module membership):

- `finance.costs.read` / `finance.costs.update`
- `finance.selling.read` / `finance.selling.update`
- `finance.profits.read`
- `finance.balances.read` / `finance.balances.update`

Quote states: `draft → pending_approval → approved → sent → negotiation|accepted|rejected|expired`. `approved` is explicit. Accepted/superseded are immutable.

CRM `POST /api/crm/leads/:id/confirm-contract` reuses historical conversion events. New conversions when 012 is present require an accepted quotation and approved/signed contract via `POST /api/quotes/contracts/:id/confirm`.
