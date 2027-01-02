# Blind evaluation procedure

This runner is for one frozen release candidate and one locked project. It was rehearsed on a
development project only. The locked project was not downloaded, opened, listed or scored.

Stages run in order: VERIFY, INPUTS, PREDICT, SEAL, UNSEAL, REPORT. A later stage refuses to
start if the previous stage is missing. A second comparison is refused by a persistent marker.

## Freeze manifest

```json
{
  "commit": "<git commit>",
  "etl_version": "v3",
  "metric_definitions": "<protocol hash>",
  "artifacts": {
    "etl/v3/contracted_quantities.parquet": "<sha256>",
    "external/extra_synonyms.json": "<sha256>"
  }
}
```

VERIFY checks the commit, a clean working tree, the protocol hash, and every artifact hash.
Any mismatch stops the run.

## Commands

```bash
python -m dyar_ai_engine.evaluation blind-verify --manifest freeze.json
python -m dyar_ai_engine.evaluation blind-inputs --project-dir <development-or-fetched-folder> --project-id <anon-id>
python -m dyar_ai_engine.evaluation blind-predict
python -m dyar_ai_engine.evaluation blind-seal
python -m dyar_ai_engine.evaluation blind-compare --i-confirm-one-comparison
python -m dyar_ai_engine.evaluation blind-report
```

The certificate workbook is copied only after SEAL:

```bash
python -m dyar_ai_engine.evaluation blind-fetch --source <folder> --certificate
```

## Input admission

A spreadsheet is refused. A PDF is admitted only when its pages look like a plan or a design
deck: enough vector lines, or dimension text together with those lines. A PDF with little or
no text is checked for page count, images, and vector lines. A scan, an unreadable PDF, or any
file that cannot be classified with confidence is refused and listed for the owner to confirm.

This remains uncertain: a plan exported as one flat image, with no vector lines and no
dimension text, is refused until the owner confirms it.

## Isolation and seal

PREDICT runs in a process that can read the fold tables and the admitted inputs. It cannot read
the artifact root or a targets folder. The prediction is hashed, written read-only, and sealed
with a timestamp. An interrupted run can be resumed from the sealed files. The sealed prediction
is not rewritten.

## Report

The report uses the same metric definitions as the development protocol: item precision, recall
and F1; missing and extra items; quantity error by compatible unit; quantity and pricing
coverage; comparable cost error; certificate reconciliation or the reason it is unsupported;
high-value mistakes; runtime; arithmetic checks. Private prediction and comparison workbooks are
written beside the report. Development-fold results are the context, not a substitute for the
blind score.

Nothing in the runner retrains, tunes, or writes back to the model.

The one-time owner-authorized run is recorded in [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md). Do not compare that sealed prediction a second time.
