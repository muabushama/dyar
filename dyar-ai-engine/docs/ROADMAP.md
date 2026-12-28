# Roadmap

Authorized branch for this work: `feature/dyar-ai-engine`. Integration with the ERP, if ever, is a separate owner-approved phase.

| Phase | Intent | In this repo now |
| --- | --- | --- |
| **0A** | Scaffold, env, CLI, docs, synthetic tests | Complete |
| **0B** | Secure Google Drive dataset ingestion (read-only API, manifests, mocked tests) | Complete (no real sync; secrets missing) |
| **0C** | Historical audit, anonymous ids, holdout lock, development-only parsers | Complete (synthetic corpus) |
| **1** | Document classification + tabular extraction on synthetic then sampled **development** files | Complete (synthetic corpus) |
| **2** | Deterministic financial engine (Decimal traces, goldens) | Complete (synthetic goldens; company rules unsigned) |
| **3** | 2D engineering drawing extraction (vector PDF, measured drafts) | Complete (synthetic goldens; real drawings not synced) |
| **4** | Interior design vision analysis (local CPU, no remote APIs) | Complete (synthetic goldens; real renders not synced) |
| **5** | Engineering quantity surveying (versioned deterministic rules) | Complete (synthetic goldens; measurement policy unsigned) |
| **6** | Independent pricing engine (private SQLite price book, Decimal attach) | Complete (synthetic book; confidential prices not in git) |
| **6.6** | End-to-end estimation MVP (predict CLI, Excel, Streamlit, real experiment) | **Current** (partially working; historical baselines; holdout sealed) |
| **7** | CPU model training on approved labelled sets; evaluation gates | Synthetic LOPO only; real `train` still blocked |
| **8** | Streamlit review UI for drafts | **MVP four screens exist**; not a data-prep platform |
| **9** | FastAPI contract for ERP (still no production deploy from this branch) | Not started |
| **10** | 3D generation / 2D-to-3D / 3ds Max / Blender | **Deferred** until the owner requests it. Reading existing 3D *images* remains in 6.6 |

## Explicit non-goals until the owner says otherwise

- Push or merge to `main`
- Hostinger deploy
- Supabase access
- Paid model APIs
- Training on confidential data copied into git
- Making the Drive folder public, or using gdown against the confidential folder
- AI self-approval of commercial or financial decisions
- Inventing current market prices or committing confidential price books
- Catalog matching / SKU unmatched queue (Part 6) remains later; it is not this phase
- Unlocking holdout or committing trained models / private feature tables
