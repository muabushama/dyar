# Database schema (implemented vs planned)

## Implemented in SQL files, not yet on live DB

See `server/migrations/001_auth_foundation.sql` and `002_crm_inventory.sql`.

## Live DB

Unchanged 15-table prototype. See backup catalog.

## Deviations from ERD v0.2

- Legacy PKs remain bigint.
- No `uid` columns on postgres-owned tables (`dyar_api` lacks ALTER).
- New `legacy_lead_customer_map` instead of rewriting `leads`.
- `lead_status_history.lead_code` is text until an ALTER/FK on `leads` is possible.
- Accounting posting rules are not encoded.
