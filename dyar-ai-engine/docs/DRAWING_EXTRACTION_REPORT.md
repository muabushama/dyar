# Drawing extraction report (Phase 3)

Vector-first 2D engineering drawing extraction. **Not training. Not invented dimensions. Not real project drawings.**

Branch: `feature/dyar-ai-engine` only. Overlay PNGs stay under `$DYAR_ARTIFACT_ROOT/drawings/overlays/` and are gitignored. Packaged goldens in `src/dyar_ai_engine/drawing/goldens/` are labelled `SYNTHETIC`.

## What it extracts

| Signal | Treatment |
| --- | --- |
| Page class | Title-first: ceiling plan / floor plan / elevation / section / furniture / lighting / other |
| Text with coordinates | pypdf `visitor_text` (PDF user space points) |
| Vector lines / paths | ContentStream `m`, `l`, `h`, `re`, `S` |
| Dimension annotations | Written `5.00 m` / `cm` / `mm`; height and opening labels excluded from scale pairing |
| Scale | Written dimension ÷ nearest **merged** collinear wall span; conflict if ratio spread > 5% |
| Room boundaries | Axis-aligned box from H/V clusters; Shapely `polygonize` fallback |
| Walls | Four sides of the reconstructed box; thickness stays `null` unless measured |
| Doors / windows | Wall gaps + `DOOR` / `WINDOW` labels; height stays `null` unless written |
| Ceiling geometry | Ceiling-plan pages only; not copied from the floor plan |
| Furniture / lighting | Supported text tokens only (`SOFA`, `DOWNLIGHT`, Arabic tokens, …) |
| Quantities | Floor area, perimeter, wall length, ceiling area, opening widths; wall **area** only with height |

Missing scale, height, or opening height stays `null`. Never zero-filled. Never inferred from typical storey heights.

## Canonical geometry JSON

`CanonicalDrawing` (`schema_version` `1.0.0`) is the 2D-to-3D contract:

- Coordinate systems: `drawing_unit=pt` (PDF user space evidence) then `world_unit=m`
- Scale: `meters_per_point` or `complete=false` with conflicts
- Rooms: `space_key`, `polygon_m`, `wall_thickness_m`, `elevation_m`, walls, openings, `source_evidence`
- Openings: width, optional height, area only when both exist
- Quantities: `ObservationKind.measured` drafts with a written basis
- Overlay path (private), conflicts, incomplete ids, `verified`

Filled extracts and overlays are not committed.

## Duplicate counting

Floor area is counted **once per `space_key`** (first floor-plan page). Ceiling area is counted only from `ceiling_plan` pages of that space. Floor polygons are not copied as ceiling.

## Quantities (synthetic golden)

SYNTHETIC living room 5 m × 4 m at 50 pt/m (250 × 200 pt). Door 1.00 m, window 1.20 m, `H=3.00 m`.

| Quantity | Value | Basis |
| --- | --- | --- |
| floor_area | 20.00 m² | closed polygon × calibrated scale |
| perimeter / wall_length_total | 18.00 m | reconstructed walls |
| wall_area_gross | 54.00 m² | 18 m × annotated 3.00 m |
| opening_area_total | `null` | opening heights not written |
| door_width / window_width | 1.00 m / 1.20 m | labels |
| ceiling_area | 20.00 m² | ceiling page only |

Conflicting written dimensions (5.00 m vs 6.00 m on the same span) block measured area and `verified`.

## Overlays and manual correction

- `write_overlay` writes a PNG under the artifact root. Real drawing overlays must stay private.
- `ManualCorrection` can replace scale or room polygons only with a non-empty `source_uri`. It does not invent sizes.

## DXF / IFC

`DxfAdapter` and `IfcAdapter` are Protocol stubs. They raise `DrawingAdapterError`. No commercial 3D runtime.

## Raster fallback

OpenCV `HoughLinesP` on a bitmap (`segments_from_raster`). Used only when **no** PDF vectors exist. Default `pypdf` **cannot rasterize** PDF pages, so a scanned PDF without vectors stays incomplete rather than guessed. Raster segments still require written dimensions before any metre quantity.

## Evaluation

`evaluate()` compares living-space quantities to `engineer_reviewed.json` with exact `Decimal` equality. The golden is a **synthetic** engineer-reviewed format. Real DYAR drawings were not available this run.

`verified=true` only when review_status is `engine_synthetic` or `engineer_reviewed` **and** there are no scale conflicts **and** floor area is present. Unreviewed PDFs never verify.

## Licensing (evaluate before commercial use)

| Library | License (as packaged) | Role | Commercial note |
| --- | --- | --- | --- |
| **pypdf** | BSD-3-Clause | **Default** PDF backend; vector text + paths | Suitable default for this public repo |
| **PyMuPDF (fitz)** | **AGPL-3.0** | Optional extra `pdf-pymupdf` | **Not default.** Requires `DYAR_ACCEPT_PYMUPDF_AGPL=1` **and** an explicit license decision. AGPL as a required dependency would license-infect a public GitHub tree. Commercial closed-source use typically needs Artifex’s commercial license, not just the extra flag |
| opencv-python-headless | Apache-2.0 | Overlay PNG, Hough raster fallback | OK |
| numpy | BSD | Arrays | OK |
| shapely | BSD | polygonize fallback | OK |
| pydantic | MIT | Canonical JSON | OK |

Do **not** enable PyMuPDF on this public repository for production without legal review. Rasterizing scanned PDFs is the main capability that would push toward PyMuPDF or another render backend.

## What was not available

Real Drive drawings were not synced (no `GOOGLE_SERVICE_ACCOUNT_JSON`). No engineer-reviewed company plans were in git (and must not be). Evaluation used the packaged SYNTHETIC golden only.

## Limits (honest)

- Axis-aligned rooms first; irregular plans fall back to Shapely and may miss walls/openings
- Wall thickness and elevations stay `null` until double-line or level annotations exist
- Furniture/lighting are labelled tokens, not reconstructed 3D solids
- Multi-room pages, curved walls, and scanned-only PDFs are incomplete, not guessed
- CLI `drawings` prints counts only (no metre payloads in stdout)
