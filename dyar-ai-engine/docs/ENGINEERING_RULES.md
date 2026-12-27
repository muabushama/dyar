# Engineering rules

Hard constraints for this package. Also see scoped [AGENTS.md](../AGENTS.md).

1. **Python 3.12**, CPU-first. Do not require CUDA.
2. **Isolation.** No edits to ERP app/server, no Supabase, no Hostinger, no production credentials.
3. **Diff scope.** Changes live under `dyar-ai-engine/` unless a root ignore is strictly required.
4. **Money** is `decimal.Decimal`. Reject `float`. Missing money is `None`, not `0`.
5. **Quantities** use the same missing-vs-zero rule.
6. **Kinds.** Label every figure `measured`, `predicted`, or `actual`. Do not mix silently.
7. **Provenance.** `source_uri` is required. No invisible scale assumptions.
8. **Never fabricate** quantities, prices, or payments.
9. **Never invent catalog products** or catalog prices.
10. **AI drafts are not approvals.** No self-approval of commercial decisions.
11. **Drive.** Official API, `drive.readonly` only. Stop if secrets/permissions are missing. Never bypass 403. Never gdown the confidential folder. Never write to Drive.
12. **Secrets stay out of git.** Empty `.env.example` only.
13. **PDF.** Default `pypdf`. PyMuPDF only after license acceptance (`pdf-pymupdf` extra + `DYAR_ACCEPT_PYMUPDF_AGPL=1`).
14. **Parameterized SQL** for SQLite (`?` placeholders).
15. **No paid APIs.** No Docker requirement.
16. **Tests** use synthetic fixtures. Assert HTTP status and persisted SQLite rows where relevant.
17. **Training.** Development LOPO only. Never unlock holdout. Never commit models or private feature tables. Never use executed qty, payments, final cost, or future prices as inputs. Official metrics are OOF.
18. **3D.** Hooks only. Do not install commercial 3D runtimes.
19. **Drawings.** Never invent dimensions or storey heights. Overlays of real plans stay private (artifact root, not git). Default PDF backend stays BSD (`pypdf`).
20. **Vision.** Local CPU only. No external vision APIs. Appearance is not a verified spec. Do not assume visible furniture is in contract. Do not train large models from scratch here.
21. **Quantities.** Never invent waste % or hidden service dimensions. Missing height/thickness stays unknown. Installed ≠ purchasing unless waste is explicit.
22. **Pricing.** Never invent current market rates. Historical comparables are flagged, not current. Holdout projects cannot seed the book. Approved overrides require actor + `source_uri`. Flag stale and missing rates. Do not copy `selling_rate` into `contractual_rate` or costs. Confidential price books stay out of git.
