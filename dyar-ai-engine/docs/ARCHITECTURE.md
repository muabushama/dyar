# Architecture

Hybrid CPU engine, twelve parts. Commercial 3D tools are **not** installed. See [3D_ENGINE_ARCHITECTURE.md](3D_ENGINE_ARCHITECTURE.md) for hooks only.

```
 Drive / local files (outside git)
              │
              ▼
   1. Ingestion & registry
              │
              ├─► 2. Document intelligence
              ├─► 3. Tabular extraction
              └─► 4. Drawing geometry (2D)
                        │
                        ▼
              5. Quantity takeoff (measured drafts)
                        │
                        ▼
              6. Catalog matching (unmatched stay unmatched)
                        │
                        ▼
              7. Predictive estimation (predicted, never presented as actual)
                        │
                        ▼
              8. Actuals reconciliation (when authorized actuals exist)
                        │
                        ▼
              9. Provenance, privacy, audit (SQLite index)
                        │
                        ▼
             10. Evaluation & governance
                        │
                        ▼
             11. Serving: CLI · Streamlit · FastAPI (future ERP only)
                        │
                        ▼
             12. 3D engine hooks (interfaces, no commercial runtime)
```

Code registry: `dyar_ai_engine.parts.ENGINE_PARTS`.

## Part 1 — Ingestion and registry

Fingerprint files (name, MIME, hash). Store blobs under `DYAR_DATA_ROOT`, never in git. Phase 0B downloads via the official Drive API (`drive.readonly` service account) when env secrets are present. See [DATASET_SETUP.md](DATASET_SETUP.md).

## Part 2 — Document intelligence

Classify drawings, BOQ spreadsheets, photos, quotes, and 3D render PDFs. Layout-aware PDF via the replaceable backend. Phase 4 design vision is local CPU only (no cloud vision). See [DESIGN_VISION_REPORT.md](DESIGN_VISION_REPORT.md). No silent assumption of scale.

## Part 3 — Tabular extraction

pandas + openpyxl for CSV/XLSX. Preserve empty quantity/price cells. Do not fill zeros.

## Part 4 — Drawing geometry (2D)

Vector PDF first (`pypdf` ContentStream + text visitor). OpenCV Hough only when no vectors exist (and only on a bitmap — default pypdf cannot rasterize pages). Shapely `polygonize` is the irregular-room fallback. Scale comes from written dimensions vs merged wall spans. Output is **measured** only when that basis exists. See [DRAWING_EXTRACTION_REPORT.md](DRAWING_EXTRACTION_REPORT.md).

## Part 5 — Quantity takeoff

Phase 5 `dyar_ai_engine.quantity` applies versioned Decimal rules to verified geometry. Installed vs purchasing, traces, and unknown-when-incomplete. See [QUANTITY_RULES_REPORT.md](QUANTITY_RULES_REPORT.md). AI quantities remain drafts until a human workflow approves them.

## Independent pricing (Phase 6)

`dyar_ai_engine.pricing` is a private SQLite price book, not SKU catalog matching. Date-aware lookup, holdout-blocked historical extracts, approved overrides, and opt-in Decimal finance attach. Never invents current market rates. See [PRICING_ENGINE_REPORT.md](PRICING_ENGINE_REPORT.md).

## Part 6 — Catalog matching

Match descriptions to SKUs. Unmatched products stay `unmatched`. Do not invent catalog items or prices (ERP catalog has no fixed selling/purchase price). This part is **not** the Phase 6 price book; SKU matching remains later.

## Part 7 — Predictive estimation

Phase 7 `dyar_ai_engine.train` fits CPU estimators with LOPO on development projects. Outputs are **predicted**. Holdout stays locked. CatBoost is coverage-gated. See [MODEL_TRAINING_REPORT.md](MODEL_TRAINING_REPORT.md). Predictions must not be labelled actual or measured.

## Part 8 — Actuals reconciliation

Bind site receipts, consumption, and approved costs when those actuals exist. Phase 0A has the type (`ObservationKind.ACTUAL`) only.

## Part 9 — Provenance, privacy, audit

Every number carries `measured | predicted | actual` plus `source_uri`. Local SQLite indexes artifacts. Logs must not dump financial fields. See [DATA_PRIVACY.md](DATA_PRIVACY.md).

## Part 10 — Evaluation and governance

Holdout protocol, metrics, and promotion gates. See [EVALUATION_PROTOCOL.md](EVALUATION_PROTOCOL.md). No model is production-eligible in 0A.

## Part 11 — Serving interfaces

| Surface | Phase 0A role |
| --- | --- |
| CLI | Working |
| Streamlit | Scaffold, synthetic banner |
| FastAPI | `/health` only, `erp_integration: false` |

## Part 12 — 3D engine hooks

Adapter interfaces for later glTF/IFC. `CanonicalDrawing` is the 2D input contract. `DxfAdapter` / `IfcAdapter` raise until implemented. No Autodesk/3ds Max install. No paid viewer.

## Cross-cutting

- Device: CPU (`DYAR_DEVICE=cpu`)
- Money: `Decimal`
- SQLite stdlib for the local index
- No ERP session, CSRF, or RBAC reuse yet — integration is a later contract
