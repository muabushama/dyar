# Restore the standalone estimator

Private artifacts stay off git. This guide never prints credentials.

## What you need

- This repository on `feature/dyar-ai-engine` at the integration merge (see [INTEGRATION.md](INTEGRATION.md)), which contains freeze RC `8a8118eff527fe4f5e7a15e261887e0b6c4eb9dd`.
- Python 3.12.
- `DYAR_DATA_ROOT` and `DYAR_ARTIFACT_ROOT` pointing at the authorized private copy (not a public folder).
- The release bundle in Agent Store `Library/media/final-release/` (or an owner copy of the same files).

## Restore the private bundle

Copy, do not retrain:

1. `etl/v3/` tables, including `contracted_quantities.parquet`.
2. `external/extra_synonyms.json`, optional `qty_factors.json` and copied geometry/matcher joblibs.
3. `finance/billed_rates.parquet`.
4. `strategy/active.json` if present (default is `v1sel_median` when absent).
5. `audit/holdout-lock.json`.
6. Vision cache under `mvp/vision-semantic-cache/` if visual candidates are needed.
7. `freeze.json` from the bundle. Compare hashes:

```bash
python -m dyar_ai_engine.release --out /tmp/freeze-check.json
python -m dyar_ai_engine.evaluation blind-verify --manifest <bundle>/freeze.json
```

`blind-verify` requires a clean working tree at the freeze commit. It does not open the locked project.

Vision weights: the default product does not load a neural vision model. Semantic evidence is the existing cache. Do not rerun 157-image inference. Optional local OpenCV/composite rendering is CPU-only.

## Launch

```bash
cd dyar-ai-engine
python -m venv .venv
. .venv/bin/activate
pip install -e '.[dev]'
python -m dyar_ai_engine doctor
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf> --info <info.txt>
python -m dyar_ai_engine app --port 8501
```

The app binds `127.0.0.1` only. Do not create a public tunnel.

## Predict without the UI

```bash
python -m dyar_ai_engine predict --pipeline v1sel_median --drawing <2d.pdf> --design <3d.pdf>
```

Do not pass a target BOQ or an actual certificate.

## Secure download

The owner copies `Library/media/final-release/` through Cursor Agent Store. Hashes are in `SHA256SUMS` inside that folder. Do not attach the bundle to a public pull request.
