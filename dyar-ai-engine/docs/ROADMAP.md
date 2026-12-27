# Roadmap

Authorized branch for this work: `feature/dyar-ai-engine`. Integration with the ERP, if ever, is a separate owner-approved phase.

| Phase | Intent | In this repo now |
| --- | --- | --- |
| **0A** | Scaffold, env, CLI, docs, synthetic tests | Complete |
| **0B** | Secure Google Drive dataset ingestion (read-only API, manifests, mocked tests) | Complete (no real sync; secrets missing) |
| **0C** | Historical audit, anonymous ids, holdout lock, development-only parsers | Complete (synthetic corpus) |
| **1** | Document classification + tabular extraction on synthetic then sampled **development** files | Complete (synthetic corpus) |
| **2** | Deterministic financial engine (Decimal traces, goldens) | **Current** (synthetic goldens; company rules unsigned) |
| **2b** | 2D drawing geometry and measured takeoff drafts | Not started (owner reassigned Phase 2 to finance) |
| **3** | Catalog matching with unmatched review queue | Not started |
| **4** | CPU model training on approved labelled sets; evaluation gates | Not started |
| **5** | Streamlit review UI for drafts | Not started |
| **6** | FastAPI contract for ERP (still no production deploy from this branch) | Not started |
| **7** | 3D hooks against open formats only | Not started |

## Explicit non-goals until the owner says otherwise

- Push or merge to `main`
- Hostinger deploy
- Supabase access
- Paid model APIs
- Training on confidential data copied into git
- Making the Drive folder public, or using gdown against the confidential folder
- AI self-approval of commercial or financial decisions
