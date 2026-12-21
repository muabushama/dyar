# Migration plan

1. Backup (done).
2. As postgres: `GRANT USAGE, CREATE ON SCHEMA public TO dyar_api;`
3. `npm run migrate --prefix server` → 001 auth, 002 CRM/inventory.
4. Bootstrap maps `app_accounts` to `users`; root login disabled until password reset.
5. Phone-normalized customer backfill into `legacy_lead_customer_map` (idempotent, no auto-merge of ambiguous phones).
6. Further numbered SQL files for catalog, procurement, stock movements, contracts, accounting (tables only; no invented posting rules).
7. Cutover: deploy this branch to Hostinger after DDL succeeds. Reconcile any Hostinger writes to legacy tables with a repeatable backfill.
8. Legacy cleanup (drop unused columns) only after explicit approval.

Never run `reset_dyar_demo` or wipe as part of this upgrade.
