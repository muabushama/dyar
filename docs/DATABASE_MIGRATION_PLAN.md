# Migration plan

Authorized project: `jhifebtucmakeugwophu`. Retired: `scscsyshotnwjnunoswa`.

1. Backup of the retired prototype (done).
2. Point `server/.env` at the new project (done).
3. `npm run verify:db --prefix server` — read-only identity check.
4. `npm run migrate --prefix server` → 000 prototype, 001 auth, 002 CRM/inventory, 003–006 remaining ERD v0.2 tables.
5. Bootstrap maps `app_accounts` to `users`; root login disabled until password reset unless `DYAR_BOOTSTRAP_ADMIN_PASSWORD` is set.
6. Phone-normalized customer backfill into `legacy_lead_customer_map` (idempotent, no auto-merge of ambiguous phones).
7. Cutover: deploy this branch to Hostinger only after explicit approval. Do not push `main`.
8. Legacy cleanup (drop unused columns) only after explicit approval.

Never run `reset_dyar_demo` or wipe as part of this upgrade.
