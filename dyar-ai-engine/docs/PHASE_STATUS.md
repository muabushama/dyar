# Phase status

| Field | Value |
| --- | --- |
| Phase | **4** interior design vision analysis |
| Status | Complete on synthetic goldens (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Real render / overlay images in git | **No** |
| Company financial records in git | **No** |
| External vision APIs | **Forbidden / unused** |
| Model training | Not started |
| Default PDF backend | pypdf (BSD); PyMuPDF not default |
| PR | Not opened |

## Acceptance (4)

- [x] Provider-independent pipeline for 3D render PDFs
- [x] PDF image extraction; replaceable page renderer (embedded composite default)
- [x] Room/section classification; near-duplicate detection; multi-view aggregation
- [x] Structured features for the listed families
- [x] Visible appearance vs unverified spec; furniture not assumed in contract
- [x] No brands, hidden installs, or precise dimensions from renders
- [x] Pydantic JSON with evidence, uncertainty, review status
- [x] Manual verification requiring `source_uri`
- [x] Optional local CPU adapter interface; remote adapters raise
- [x] Precision/recall vs engineer-reviewed SYNTHETIC golden
- [x] `docs/DESIGN_VISION_REPORT.md`; private artifacts gitignored
- [ ] Real-render evaluation (blocked: no synced drawings)

## Prior phases

0B–3 remain complete on synthetic corpora. Real Drive sync still blocked.

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md).
2. No real engineer-reviewed 3D renders in this environment. Do not commit them.
3. Full-page PDF raster needs optional pdfium (or AGPL PyMuPDF after legal review).
4. Accountant/owner approval of pending finance policy ids before real certificates.
