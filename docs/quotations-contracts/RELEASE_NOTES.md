# Phase 5 release notes (do not merge or migrate production)

- Branch: `feature/quotations-contracts`
- Additive isolated migration `012_quotations_contracts.sql` (not in production `REQUIRED_MIGRATIONS`)
- New module `/quotes` with six tabs
- Shared commercial conversion service
- Customer quotation PDF (selling amounts only)

Production migrate (`012`–`015`), merge of PR #12 to `main`, and Hostinger Git auto-deploy remain owner-only. Cutover order: backup → migrate 012–015 → verify checksums → merge `main` (Hostinger `npm run build` / `npm start`). See `docs/PROJECT_STATUS.md`.
