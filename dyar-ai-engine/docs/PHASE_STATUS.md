# Phase status

| Field | Value |
| --- | --- |
| Phase | **3** 2D engineering drawing extraction |
| Status | Complete on synthetic goldens (this checkpoint) |
| Branch | `feature/dyar-ai-engine` |
| ERP files modified | **No** |
| Drive download | Implemented; real Google call blocked without secrets |
| Real sync this run | **No** |
| Real drawing overlays in git | **No** |
| Company financial records in git | **No** |
| Excel formula evaluation | **No** |
| Holdout targets unused | **Yes** |
| Model training | Not started |
| Default PDF backend | pypdf (BSD); PyMuPDF not default |
| PR | Not opened |

## Acceptance (3)

- [x] Replaceable PDF backend; vector PDF before raster
- [x] Page classification; text with coordinates; vector lines/paths
- [x] Dimension annotation parsing; scale from written dimensions
- [x] Conflicting scales/dimensions detected; measured area blocked
- [x] Room boundaries, polygon reconstruction, walls, doors/windows
- [x] Ceiling geometry; furniture/lighting as supported symbols
- [x] No duplicate floor counting across drawings of the same space
- [x] Floor area, perimeter, wall lengths, ceiling area; wall area only with height
- [x] Opening area only when width **and** height exist (else `null`)
- [x] Canonical geometry JSON (coords, units, thickness, polygons, elevations, openings, evidence)
- [x] Private overlays + manual correction requiring `source_uri`
- [x] DXF/IFC adapters as interfaces only
- [x] Evaluate vs engineer-reviewed SYNTHETIC golden
- [x] `docs/DRAWING_EXTRACTION_REPORT.md` + licensing notes
- [ ] Real-drawing evaluation (blocked: no synced drawings; overlays must stay private)

## Prior phases

0B–2 remain complete on synthetic corpora. Real Drive sync still blocked.

## Blockers

1. Owner Drive setup in [DATASET_SETUP.md](DATASET_SETUP.md).
2. No real engineer-reviewed drawings in this environment. Do not commit them.
3. PDF rasterization of scans needs a render backend; default pypdf cannot rasterize. PyMuPDF is AGPL — not enabled.
4. Accountant/owner approval of pending finance policy ids before real certificates.
