# Decisions (Phase 0A)

## ADR-001 — Isolated Python package

**Decision:** All AI engine code lives in `dyar-ai-engine/` and is independently executable.

**Why:** Protect the ERP deploy path (Hostinger auto-deploys `main`) and keep RBAC/money rules out of an experimental stack.

## ADR-002 — Branch `feature/dyar-ai-engine`

**Decision:** Development target and only integration base is `feature/dyar-ai-engine`. `feature/ai-engine` exists as an empty pointer at the same SHA as `main` and is not used for commits.

**Why:** Owner instruction. Never push `main`. Never change the default branch.

## ADR-003 — PDF backend is replaceable; PyMuPDF is not default

**Decision:** Default backend is `pypdf` (BSD). PyMuPDF (AGPL-3.0) is optional extra `pdf-pymupdf` and requires `DYAR_ACCEPT_PYMUPDF_AGPL=1`.

**Why:** This GitHub repository is public. Bundling AGPL as a required dependency would license-infect the tree. A protocol (`PdfBackend`) keeps the door open.

## ADR-004 — Data outside git; Drive download is read-only and secret-gated

**Decision (updated 0B):** Ingest uses Google Drive API v3 with `drive.readonly`. Credentials come from `GOOGLE_SERVICE_ACCOUNT_JSON`. Missing secrets print owner setup and stop before any Google call. gdown is refused for the confidential folder. Manifests and blobs stay under `DYAR_DATA_ROOT` / `DYAR_ARTIFACT_ROOT`.

**Why:** Confidential construction files must not land in a public repo. The owner authorized a least-privilege service-account ingest, not a public folder.

## ADR-005 — Decimal money; three observation kinds

**Decision:** `parse_money` rejects floats. Models use `measured | predicted | actual`. Missing ≠ zero.

**Why:** Matches ERP money discipline and ERD rule that AI quantities are drafts with measurement basis.

## ADR-006 — SQLite local index, not Supabase

**Decision:** Phase 0A persistence is stdlib sqlite3 for an artifact index only.

**Why:** No production database access authorized.

## ADR-007 — CPU stack including CatBoost/sklearn, no training

**Decision:** Libraries are installed for import/smoke tests. Training commands are not provided in 0A.

**Why:** Owner: do not train models yet.

## ADR-010 — Official Drive API over gdown

**Decision:** Primary path is `google-api-python-client` + service account Viewer share. gdown is an optional extra for a different, explicitly authorized public/anonymized folder.

**Why:** Least privilege, pagination, checksums, and no requirement to make the dataset public.

## ADR-011 — Holdout locked before target reads

**Decision:** Anonymous project ids and the final holdout are chosen from folder path + document-class completeness. Certificate quantities, rates, and payments are not inputs to the split. Development tools raise if they read holdout target files.

**Why:** Prevent leakage of the locked evaluation project into feature work and model fitting.

## ADR-012 — Canonical ETL tables; presence is not a number

**Decision:** Phase 1 writes engine-local canonical tables (JSONL + Parquet) under `DYAR_ARTIFACT_ROOT/etl/v1/`. Observed numbers use `present | zero | missing | unknown | na`. Catalog keys include family, spec, and unit. Project-wide quantities stay `project_scope` and are never copied onto rooms.

**Why:** Interior finishing BOQs mix Arabic/English text, empty cells, explicit zeros, and leftover project quantities. Collapsing those into floats or spreading leftovers across rooms would fabricate training labels.

## ADR-013 — Deterministic financial engine, not Excel

**Decision:** Phase 2 certificate math is pure Python `Decimal` with traces. `openpyxl` is not a formula engine. Cached Excel values are never treated as correct. Incomplete records cannot be verified. Company financial records stay out of git.

**Why:** Historical workbooks mix period vs cumulative layouts and untrusted formulas. Exact arithmetic on approved structured inputs is the only result we will call reconciled.

## ADR-014 — Vector PDF first; no invented drawing dimensions

**Decision:** Phase 3 takeoff is measured only when written dimensions calibrate scale. Default backend remains `pypdf` (BSD). Collinear wall fragments (door/window gaps) are merged before pairing dimensions. Ratio spread > 5% is a conflict and yields `null` areas. Wall area requires annotated height. Opening area requires width **and** height. Floor area is counted once per `space_key`; ceiling area only from ceiling pages. Overlay PNGs stay under `DYAR_ARTIFACT_ROOT` and out of git. DXF/IFC are interface stubs.

**Why:** Owner Phase 3: never invent dimensions; prioritize vectors; evaluate AGPL before commercial PyMuPDF; keep real drawing overlays private.

## ADR-015 — Local design vision; no remote providers

**Decision:** Phase 4 reads 3D render PDFs with pypdf image XObjects, CPU caption rules, and near-duplicate hashes. Features are visible appearance drafts (`spec_status=unverified`). Furniture is never assumed in contractual scope. Brands, hidden installs, and millimetre sizes are stripped or ignored. Manual verification needs `source_uri`. Optional adapters must be local CPU artifacts; external vision APIs raise. No large DL training.

**Why:** Owner Phase 4: provider-independent, company documents must not leave the machine, appearance is not a spec.

## ADR-016 — Deterministic QS; no invented waste

**Decision:** Phase 5 takeoff is pure Decimal rules (`dyar-qs-v1`). Installed quantities come from verified geometry and listed surfaces. Purchasing applies waste only when the policy names the family. Hidden services stay `unknown_needs_review`. Opening deducts require both width and height. Shared masonry uses `count_structure`. Outdoor rooms are not interior floor. Approved wall-height corrections recompute dependents.

**Why:** Owner Phase 5: versioned rules, traces, never invent waste % or hidden dimensions.

## ADR-017 — Independent price book; never invent market rates

**Decision:** Phase 6 prices live in a private SQLite book under `DYAR_ARTIFACT_ROOT`. `material_cost`, `labor_cost`, `selling_rate`, and `contractual_rate` are separate Decimal TEXT columns. Lookup is date-aware: `historical_eval` uses `min(as_of, prediction_cutoff)`; new projects use latest approved catalog rows. Fallback is exact approved → approved equivalent spec → historical comparable from permitted non-holdout projects → unknown needing manual input. Historical comparables are labelled not-current-market. Drafts are unused. Stale/missing fields are flagged. Approved overrides supersede prior rows and append audit events. Finance attach fills missing supply/install rates from material/labor only; it never copies selling into contractual or cost. `*.sqlite` stays out of git.

**Why:** Owner Phase 6: configurable private book, no invented market prices, holdout isolation, Decimal integration.

## ADR-018 — CPU LOPO training; holdout stays locked

**Decision:** Phase 7 trains only on development projects with leave-one-project-out. Transforms and nested Ridge α are fit on the outer training projects. Features are an inference-time allowlist (areas, rooms, geometry, openings, ceilings, design flags, known scope, metadata). Executed qty, payments, final cost, and future prices raise `LeakageError`. CatBoost requires ≥ 20 projects and ≥ 200 rows; item-specific models need a family in ≥ 4 train projects. Physical qty predictions are clipped at 0; deviations are a separate task. Official metrics are OOF; the selected model is the simplest that beats historical median by a fixed margin. Sklearn uses float64 only at the estimator boundary; reported money/qty errors are Decimal. Artifacts go under `DYAR_ARTIFACT_ROOT/train/v1/` with a config fingerprint; missing dest is a blocker, not a git write. Synthetic corpora are software tests, not independent real projects.

**Why:** Owner Phase 7: ~9 projects, CPU-first, no holdout unlock, no committed models, no leakage of actuals into X.

## ADR-008 — FastAPI and Streamlit are stubs

**Decision:** FastAPI exposes `/health` with `erp_integration: false`. Streamlit shows a synthetic-only banner.

**Why:** Dependencies were requested now; wiring to ERP was forbidden.

## ADR-009 — opencv-python-headless

**Decision:** Use the headless wheel.

**Why:** CPU/server environment; no GUI.

## ADR-019 — Local open-weight vision is evidence, not scope

**Decision:** Phase 7D runs SmolVLM2-2.2B-Instruct (Apache-2.0, GGUF Q8_0) through a loopback-only llama.cpp server on CPU. Weights are pinned by revision and SHA-256 and live outside git. The model answers closed questions only. Its evidence may add `optional` items or mark items `confirm`; it never makes an item `required`, sets a quantity, or chooses the projects that quantities come from. Workbook totals count `required` rows only.

**Why:** Company renders must not leave the machine and no spending was authorized. Measured on development folds, vision did not improve item F1 beyond noise, and vision-chosen neighbours worsened quantity WAPE from 1.0071 to 1.7396. Qwen2.5-VL-3B was rejected because its licence is non-commercial.

## ADR-020 — Primary item targets are contracted quantities

**Decision:** The primary item-target rule is `contracted` (`targets-2`). A positive contracted quantity is required. `contracted_or_billed` remains computed and reported beside it as a sensitivity check. Metric definitions, promotion thresholds, and the meaning of either rule stay as frozen in `eval-2`.

Working line classes:

- A BOQ line whose contracted quantity is blank or zero, and that was never billed on any certificate, is an unused shared-template line. It is outside that project's scope and is not a required prediction.
- A line with no contracted quantity that was later billed is an addition or variation agreed during the work. The estimator works from drawings and design before execution, so these lines are not required predictions.
- Project items with no billing columns stay unresolved and ignored on both sides. They are not reclassified.

Headline development numbers stay the already measured contracted figures for default `v1sel_median` on `etl/v3`: required precision 0.5701, recall 0.5896, F1 0.5724, all-target quantity error 0.5356, comparable cost error 0.6756. Owner targets remain unmet.

**Why:** The owner asked the coordinator to choose the scoring rule that is correct and most suitable for DYAR's estimation work. This is a working rule chosen from the file pattern, not a line-by-line owner review of every row. Unused shared-template lines and later billed variations are outside the pre-execution estimate.

## ADR-021 — Default stays `v1sel_median` after later measurements

**Decision:** The default stays `v1sel_median` on `etl/v3`, primary rule `contracted`. Measured official eval-2 figures remain required F1 0.5724, all-target quantity error 0.5356, comparable cost error 0.6756.

Measured and not promoted:

- Retrieval/predictor: required F1 0.5724, quantity error 0.5398, cost error 0.6851. 690 of 690 quantities used the median. Drawing quantities were missing on all 8 folds. That change is not merged.
- Supervised experiment H, official harness: required F1 0.5784, quantity error 0.5445, cost error 0.6802. Item gain 0.0061 is below 0.02. Quantity and cost are worse.
- External models are fitted and saved privately. They are not DYAR project models and did not change the default.
- Canonical mapping stays opt-in. The high-impact review pack is private. Uncertain mappings stay provisional.

Experiments D, E, and F stay unavailable for DYAR fold scoring. Experiment I stays unavailable because no component was promoted. Owner targets remain unmet.

**Why:** Promotion requires a measured gain that holds the frozen endpoints. The later candidates either regressed quantity and cost, missed the item-gain threshold, or could not be scored as DYAR fold predictors.

## ADR-022 — Global engineering vs Egyptian finance

**Decision:** Geometry and quantity-structure datasets may be global. Financial rates used for Egyptian estimates must already be in EGP. Foreign catalogs stay in their currency. No FX conversion. ResPlan pickle is converted in an isolated subprocess that refuses credential-like environment variables. The versioned Egyptian book is `egypt-v1` (CAPMAS retail as `material_cost` plus DYAR development history as `historical_comparable`). Protocol experiments D, E, and F stay unavailable: new geometry corpora are not grouped DYAR fold predictors and there are still no full-building external drawing+BOQ pairs. Large-Scale IFC (Zenodo 23319644) stays unused until the 2027-02-15 embargo. MLSTRUCT-FP stays blocked as form-gated. Working commits for this work land on `develop/dyar-ai-engine` only.

**Why:** Owner instruction: most accurate standalone Egyptian finishing estimator; DYAR has no extra historical projects; Cursor-only; zero paid APIs. Accuracy goals remain objectives, not guarantees. Headline eval-2 baseline stays required F1 0.5724, quantity error 0.5398, cost error 0.6851; blind historical F1 0.5641.
