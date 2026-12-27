# Design vision report (Phase 4)

Provider-independent interior-design vision for **3D render PDFs**. **Not training. Not remote APIs. Not brands, hidden installs, or invented dimensions.**

Branch: `feature/dyar-ai-engine` only. Page images and overlays stay under `$DYAR_ARTIFACT_ROOT/vision/` and are gitignored. Packaged goldens in `src/dyar_ai_engine/vision/goldens/` are labelled `SYNTHETIC`.

## Pipeline

1. **Image extraction** — pypdf embedded XObjects (BSD). Default path; no page rasterizer required.
2. **Page rendering** — replaceable: default composites extracted images with OpenCV; optional `pypdfium2` (Apache/BSD extra `pdf-pdfium`); PyMuPDF remains AGPL-gated and off.
3. **Room / section classification** — caption text (living, bathroom, kitchen, bedroom; perspective / elevation / detail).
4. **Near-duplicates** — 8×8 average hash **or** close mean BGR for the same `room_key`. Later views set `duplicate_of`.
5. **Multi-view aggregation** — one visible family per room. Captions on duplicate views are not counted again.
6. **Structured features** — CPU token rules on captions (plus optional local joblib adapter if present).
7. **Manual verification** — `source_uri` + reviewer required before `spec_status=verified_from_spec`.
8. **Evaluation** — precision/recall on `(room_key, family)` vs engineer-reviewed SYNTHETIC golden.

## Candidate families

floor/wall finishes, decorative panels, wall moldings, gypsum board, ceiling designs, lighting types, mirrors, doors, furniture, built-in carpentry, bathroom fixtures, kitchen cabinets, glass partitions.

## Appearance vs spec vs contract

| Field | Automatic vision | Manual spec review |
| --- | --- | --- |
| `appearance` / `appearance_status` | Visible labels only | Unchanged unless reviewer edits |
| `spec_status` | Always `unverified` | `verified_from_spec` with `source_uri` |
| `in_contract_scope` | Always `null` | Reviewer may set; **furniture stays null unless they do** |
| Brands | Stripped (`ACME`, `ماركة`) | Must not be invented |
| Hidden installs | Ignored (waterproofing, insulation, membranes) | Spec sheet only |
| Dimensions | Patterns like `600x600` stripped; never measured from a render | Drawing/spec pipeline only |

Visible furniture is **not** assumed to be in contractual scope.

## Canonical JSON

`CanonicalDesignVision` (`schema_version` `1.0.0`): rooms, views (hashes, duplicate links, private PNG paths), features (family, appearance, uncertainty, evidence, review status), `remote_api=false`, `training=false`, optional `metrics`.

## Evaluation (synthetic golden)

14 visible families across living / bathroom / kitchen. Precision **1.00**, recall **1.00** on the packaged golden. Unreviewed PDFs cannot verify. CLI `vision --synthetic` prints counts and P/R only (no appearance payload).

## Adapters

- Default: `NullAdapter` (no weights).
- Optional local `DYAR_ARTIFACT_ROOT/vision/local_adapter.joblib` must expose `infer` and `local_only=true`. Unknown or remote-marked pickles are refused.
- `RemoteVisionAdapter` always raises. Company documents are never uploaded.

Do **not** train large deep models from scratch in this phase. Do **not** call cloud vision APIs.

## Licensing

| Library | License | Role |
| --- | --- | --- |
| pypdf | BSD-3-Clause | Default PDF + image XObjects |
| opencv-python-headless | Apache-2.0 | Decode, hash, overlays |
| numpy | BSD | Hashes / arrays |
| pypdfium2 (optional extra `pdf-pdfium`) | Apache-2.0 / PDFium BSD | Full-page raster if installed |
| PyMuPDF | AGPL-3.0 | Not default |

## What was not available

Real Drive renders were not synced. No company 3D PDFs entered git. Evaluation used the SYNTHETIC golden only.

## Limits

- Caption/legend driven; unlabeled photoreal views stay incomplete, not guessed
- aHash is weak on flat color fields; mean-color backs it up for same-room views
- Optional local adapters are not shipped; none are downloaded
- Full PDF raster still needs pdfium (or AGPL PyMuPDF after legal review)
