# Roadmap

Authorized branch for this work: `feature/dyar-ai-engine`. Integration with the ERP, if ever, is a separate owner-approved phase.

| Phase | Intent | In this repo now |
| --- | --- | --- |
| **0A** | Scaffold, env, CLI, docs, synthetic tests | **Current** |
| **0B** | Local dataset layout, inventory of Drive file types **without download automation**, schema freeze | Not started |
| **1** | Document classification + tabular extraction on synthetic then sampled real files (manual copy, not CLI Drive) | Not started |
| **2** | 2D drawing geometry and measured takeoff drafts | Not started |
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
- Auto-download of folder `16FMoe27h_M9WoILMcknhP5uMkohBzmqc`
- AI self-approval of commercial or financial decisions
