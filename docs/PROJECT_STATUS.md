# DYAR project status

Checkpoint for agents. Details live in the linked docs — do not copy them here.

## Completed (on `main` unless noted)

| Phase | What | Canonical |
| --- | --- | --- |
| Foundation | Auth, RBAC, migrations `000`–`007` | `AGENTS.md`, `docs/AUTHORIZATION_ARCHITECTURE.md` |
| Phase 3 CRM | Customers, leads, scopes, `008` | `docs/CRM_INTEGRATION_CONTRACTS.md`, `docs/PHASE3_CRM_VERIFICATION.md` |
| Phase 3.5 / 3.9 | UX, cache, realtime restore, `009`–`010` | `docs/PHASE3_5_VERIFICATION.md`, `docs/NETWORK_AND_PERFORMANCE_POLICY.md` |
| Phase 4 Technical Office | Surveys, drawings, BOQ, `011` | merged PR #11 at `891ac8f` / `93253e9` |

`docs/IMPLEMENTATION_PROGRESS.md` is the older `main` snapshot (2026-12-22).

## Current

**Phase 5 — Quotations & Contracts** on `feature/quotations-contracts` (Draft PR #12). Final acceptance 2026-12-25: `scopedQuotation` reads status under `FOR UPDATE`; lock regression passed; browser six tabs + BOQ→confirmed contract→accepted addendum; idle overview GETs limited to auth/sync/overview. Payment stages remain **unverified** until accounting allocations exist.

Presentation must match Stitch project `9430699551433759440` (QC-D01–D31 / QC-M01–M31 / QC-DARK-*). See `docs/quotations-contracts/DESIGN_REFERENCES.md`.

Additive `012_quotations_contracts.sql` is **not** in production `REQUIRED_MIGRATIONS`. Isolated migrate applies 000–012.

## Blockers / owner-only

- Do not merge this PR, deploy Hostinger, or apply `011`/`012` to production.
- Cloudflare R2 remains deferred. Use existing private filesystem storage.

## Later (not this branch)

`docs/NEXT_PHASE_BACKLOG.md` and remaining ERP modules. Accounting posting policies are not invented here.
