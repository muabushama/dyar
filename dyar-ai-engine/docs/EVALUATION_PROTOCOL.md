# Evaluation protocol

Protocol version `eval-2`. The primary item-target rule is `contracted`. The hash of the frozen metric and protocol sources is checked by
`python -m dyar_ai_engine.evaluation status`. A change to those sources needs a new version. This note records the primary rule; it does not change metric definitions, promotion thresholds, or the meaning of either target rule.

Corrected ETL tables (`etl/v3`) are the primary targets. Legacy `etl/v2` numbers stay available
for reference. The harness sets the ETL version once. Every result stores that version inside
the target fingerprint. Results scored on different fingerprints are not compared.

## Split

- The unit is the whole project. There is no random row split.
- Each development project is left out in turn. Its BOQ, certificate, prices and item text are
  removed from the fold tables, including the pooled catalog.
- Model and threshold choices, when a strategy makes them, happen only on inner folds of the
  training projects.
- External examples must carry a source building or project, and one source cannot sit on both
  sides of a split.
- The locked project is not downloaded, opened, listed or scored by this harness.

## Leakage checks

The run stops if any of these fail:

- a project folder is on neither list of the holdout lock
- any file in the locked folder is opened or listed
- the evaluated project, or the locked project, remains in a fold table
- two development projects share a document hash or have nearly the same BOQ
- a predicted item key exists only in the evaluated project's own BOQ
- a dated price is later than the prediction date, or a price date cannot be read
- a fitted artifact does not name the projects it was fitted on

All 4,427 development prices are undated, so a future-price check cannot be proved from the
data. Parsers and layout rules were written after seeing the development workbooks. That
knowledge is disclosed; it is not treated as independent evidence.

## Targets

The primary item-target rule is `contracted` (`targets-2`). A positive contracted quantity is
required. `contracted_or_billed` remains computed and reported beside it as a sensitivity check.
It is not the primary rule. Metric definitions, promotion thresholds, and the meaning of either
rule are unchanged.

Working line classes for this primary rule, chosen from the file pattern rather than a
line-by-line owner review of every row:

- A BOQ line whose contracted quantity is blank or zero, and that was never billed on any
  certificate, is an unused shared-template line. It is outside that project's scope and is not
  a required prediction.
- A line with no contracted quantity that was later billed is an addition or variation agreed
  during the work. The estimator works from drawings and design before execution, so these lines
  are not required predictions.

- `contracted` (`targets-2`): a positive contracted quantity is required.
- `contracted_or_billed` (`targets-2`): required if contracted or later billed with a positive
  executed quantity. Project `anon-3ff6` has no billing columns, so its 32 uncontracted items
  stay unresolved and are ignored on both sides.

Training rows follow the rule being scored. The quantities worker's private billing labels give
macro F1 0.468 on the current default predictions. Positive executed quantity is a smaller set
than those labels, so that 0.468 figure is reported beside the executable rule, not substituted
for it.

Comparable cost is predicted quantity times the predicted rate, divided into the target value.
A missing predicted rate stays missing. The target rate is never substituted. Per-unit quantity
figures stay in the headline because mixed-unit WAPE mostly follows m2.

## Experiments still waiting

| Experiment | Status |
| --- | --- |
| C corrected taxonomy | available when an identity map is passed; scored on this integration; map stays opt-in |
| D external taxonomy | unavailable for DYAR fold scoring; matcher fitted, 0 confident matches on 542 catalog items, no fold predictions |
| E external geometry | unavailable; Swiss geometry is not paired with DYAR BOQ quantities; development drawings produced no measured areas; Pakistan pairs are room-level and drawings are not in the bundle |
| F external paired projects | unavailable; no full-building external pair with both inputs and a BOQ |
| G cached semantic vision | available now |
| H trained ML | executed on the official harness; not promoted |
| I combined hybrid | unavailable; no component was promoted, so there is no combined hybrid to score |

The primary quantity rule takes the latest sheet that states a quantity and adds separate lines
on that sheet. The legacy rule keeps the last present row.

## Metrics

Reported for every strategy:

- macro and micro precision, recall and F1, for both item rules
- missing and extra items
- optional-candidate coverage and hit rate
- high-value missing items: the fewest required items that make up 80% of priced value
- quantity coverage, matched-item error, and all-target error
- quantity MAE and WAPE inside one compatible unit; units are never added together
- comparable cost error as a share of priced value, never as an amount
- independent certificate reconciliation, or the reason it is unsupported
- worst project, runtime and peak memory

Legacy precision, recall, F1, quantity WAPE, coverage and cost WAPE stay computable unchanged.

The published legacy cost WAPE of 11.35 on the old tables is a macro mean of per-project ratios.
It substitutes the actual rate when the predicted rate is missing, and it inherits the repeated
quantity-header error. It is not a comparable cost error.

## Identities

Every strategy is scored under the same identity map and again under the original keys. Each
result reports the number of distinct identities. A strategy sees only map entries for keys
that occur in its training projects.

## Promotion

The primary item endpoint is macro required-item F1. The primary quantity endpoint is all-target
quantity error. A candidate is promoted only if the mean paired gain is at least 0.02 and the
one-sided exact sign-flip p-value is at most 0.05 after Holm adjustment. Listed F1 may not fall
by more than 0.01. Worst project, all-target quantity error, coverage and missing high-value
share may not worsen by more than 0.02. Arithmetic must hold. Fold intervals are too narrow,
because the folds share training projects.

## Plug-in interface

An experiment exports `experiment`, an `evaluation.strategies.Experiment`.

```python
from dyar_ai_engine.evaluation.strategies import Experiment

def factory():
    return MyStrategy()

experiment = Experiment("X", "short name", factory)
```

A strategy implements `fit(fold)` and `predict(fold)`. `fold` exposes training tables, training
labels, documents, `history()`, `inner_folds()` and `score()` on inner folds only. The evaluated
project's targets are not in the child process.

```bash
python -m dyar_ai_engine.evaluation run --experiment B --train-version v3 --target-version v3
python -m dyar_ai_engine.evaluation run --experiment X --plugin my_plugin
```

Experiments D, E, F and I stay unavailable until eligible data or artifacts exist. Experiment H was executed on the official harness and was not promoted.

## Measured reference

Development LOPO, original identities, Landlock isolation. Legacy figures use the unchanged
scorer. New figures use the rules above.

| Run | Legacy F1 | Legacy qty WAPE | Legacy cost WAPE | Listed F1 | Required F1 | All-target qty error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B, old train, old targets | 0.5703 | 1.0071 | 11.3528 | 0.5704 | 0.5303 | 0.6007 |
| B, old train, corrected targets | 0.5703 | 0.9330 | 11.2836 | 0.5704 | 0.5135 | 0.5780 |
| B, corrected train and targets | 0.5703 | 0.3955 | 0.4164 | 0.5704 | 0.5135 | 0.5596 |
| A, corrected train and targets | 0.5703 | 0.3267 | 0.3313 | 0.5704 | 0.5135 | 0.5213 |
| G, corrected train and targets | 0.5707 | 0.3955 | 0.4164 | 0.5707 | 0.5138 | 0.5596 |
| Historical median, corrected | 0.5703 | 0.3267 | 0.3313 | 0.5704 | 0.5135 | 0.5213 |

The old-table reference reproduced exactly: macro precision 0.5823, recall 0.5730, F1 0.5703,
quantity WAPE 1.0071, coverage 0.6498, cost WAPE 11.3528, micro 600 / 1,036 / 1,073. Semantic
vision F1 on the old tables is 0.5707. All 157 cached vision observations matched the current
cache key. After the linear-metre unit fix, v3 `contracted_quantities.parquet` has SHA-256
`87dccd3ab6ec270380d6af8209541017bbade71b84088e978180096156a2db46`. The contracted-target
fingerprint is `c1f39758e570f9b4b8e0f19ffd1fcd97555a00806db45997498309d65c9484d4`.
Project items are 1,072. Default listed F1 is 0.5706.

The legacy WAPE improvement from 1.0071 to 0.3955 holds only when training rows and targets are
both corrected. On corrected targets, all-target quantity error moves from 0.6007 to 0.5596.
Per-unit all-target WAPE also falls for lm, m2, pcs and lump sums. The middle row does not hold:
lump-sum matched WAPE is 99.95 and pcs all-target WAPE rises from 1.1535 to 2.1143, because the
old training quantities are still wrong.

On corrected targets the historical median beats the current default on quantity error
(0.5213 against 0.5596) and on legacy quantity WAPE (0.3267 against 0.3955). Listed recall
ceiling is 0.6359. Required recall ceiling is 0.7061. Worst listed F1 is project `anon-3ff6`
at 0.4822.

Independent certificate reconciliation is supported for two development projects and unsupported
for the other six, because no independent total is present. Both supported comparisons are
flagged as possible partial sheets.
