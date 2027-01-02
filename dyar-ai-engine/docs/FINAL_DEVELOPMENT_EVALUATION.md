# Final development evaluation

Sanitized. Development projects only. The locked project was not opened, listed or scored. Metric definitions are the frozen `eval-2` protocol. This note does not change them.

## Decision

The default is **`v1sel_median`**: V1 item selection and historical median quantities, on `etl/v3`.

The primary item-target rule is now **`contracted`** (`targets-2`). A positive contracted quantity is required. `contracted_or_billed` remains computed and reported beside it as a sensitivity check. It is not primary. Metric definitions, promotion thresholds, and the meaning of either rule are unchanged.

Working line classes, chosen from the file pattern rather than a line-by-line owner review of every row:

- A BOQ line whose contracted quantity is blank or zero, and that was never billed on any certificate, is an unused shared-template line. It is outside that project's scope and is not a required prediction.
- A line with no contracted quantity that was later billed is an addition or variation agreed during the work. The estimator works from drawings and design before execution, so these lines are not required predictions.
- Project items with no billing columns stay unresolved and ignored on both sides, as the protocol already says. They are not reclassified.

Headline development numbers for default `v1sel_median` on `etl/v3`, contracted, retrieval-corrected runtime: required precision 0.5701, recall 0.5896, F1 0.5724, all-target quantity error 0.5398, comparable cost error 0.6851. Previously published quantity 0.5356 and cost 0.6756 were measured before unused-template exclusion; they are not this runtime. Owner targets remain unmet.

Final training pass (owner A–G) did not promote a replacement. Drawing floor coverage is 4 of 8 projects; engineering quantities fired on 28 of 690 default-selection lines. See [FINAL_MODEL_TRAINING_REPORT.md](FINAL_MODEL_TRAINING_REPORT.md).

Evidence, contracted targets, identical folds:

- Required-item F1 is unchanged at 0.5724. The item endpoint does not promote the change.
- All-target quantity error falls from 0.5702 to 0.5356. Mean gain 0.0346, Holm p 0.0078, better in 8 of 8 folds. Guards hold. The quantity endpoint promotes the median.
- The same quantity promotion holds on the contracted-or-billed rule: error 0.6067 to 0.5753, gain 0.0314, Holm p 0.0078.

`v1sel_v2qty` remains selectable. Experiment A, the historical baseline, matches the new default on these folds because both use V1 selection and median quantities when area rules do not fire.

Command:

```bash
python -m dyar_ai_engine estimate --drawing <2d.pdf> --design <3d.pdf>
python -m dyar_ai_engine predict --pipeline v1sel_median --drawing <2d.pdf> --design <3d.pdf>
```

## Setup

Leave-one-project-out on 8 development projects. Train and target tables are `etl/v3`. The contracted-target fingerprint is `c1f39758e570f9b4b8e0f19ffd1fcd97555a00806db45997498309d65c9484d4`. Training rows follow the rule being scored. Listed metrics still count every BOQ row. Isolation was Landlock. Vision used the existing cache only.

Previously published listed F1 near 0.57 used every listed item in training. This run aligns training with the contracted rule, so listed recall and listed F1 are lower. That is a protocol effect, not a change in the metric definition.

## Contracted targets

| Experiment | Required P | Required R | Required F1 | Listed F1 | All-target qty error | Coverage | Cost error | Worst required F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A historical baseline | 0.5701 | 0.5896 | 0.5724 | 0.4994 | 0.5356 | 0.5896 | 0.6756 | 0.4229 |
| B `v1sel_v2qty` | 0.5701 | 0.5896 | 0.5724 | 0.4994 | 0.5702 | 0.5896 | 0.7266 | 0.4229 |
| New default `v1sel_median` | 0.5701 | 0.5896 | 0.5724 | 0.4994 | 0.5356 | 0.5896 | 0.6756 | 0.4229 |
| C canonical taxonomy | 0.5677 | 0.5949 | 0.5737 | 0.5008 | 0.5662 | 0.5949 | 0.7237 | 0.4205 |
| G cached semantic vision | 0.5701 | 0.5896 | 0.5724 | 0.4994 | 0.5702 | 0.5896 | 0.7266 | 0.4229 |

C is scored under the canonical identity map. Compared with the new default under that same map, required F1 moves by -0.0002 and quantity error rises by 0.0316, because C still uses V2 quantities. C is not promoted.

G matches B. Cached vision does not change required items on these folds. G is not promoted against the new default.

## Contracted or billed

| Experiment | Required P | Required R | Required F1 | Listed F1 | All-target qty error | Coverage | Cost error | Worst required F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A historical baseline | 0.5830 | 0.5285 | 0.5485 | 0.4994 | 0.5753 | 0.5449 | 0.6756 | 0.4405 |
| B `v1sel_v2qty` | 0.5830 | 0.5285 | 0.5485 | 0.4994 | 0.6067 | 0.5449 | 0.7266 | 0.4405 |
| New default `v1sel_median` | 0.5830 | 0.5285 | 0.5485 | 0.4994 | 0.5753 | 0.5449 | 0.6756 | 0.4405 |
| C canonical taxonomy | 0.5803 | 0.5331 | 0.5498 | 0.5008 | 0.6030 | 0.5497 | 0.7237 | 0.4379 |
| G cached semantic vision | 0.5830 | 0.5285 | 0.5485 | 0.4994 | 0.6067 | 0.5449 | 0.7266 | 0.4405 |

## Per-unit all-target quantity error, contracted, new default

| Unit | All-target WAPE |
| --- | ---: |
| lm | 0.7815 |
| m2 | 0.5962 |
| pcs | 0.3606 |
| lump sum | 0.2593 |
| m3 | 1.0000 |
| unknown | 1.0000 |

## Legacy metrics, reference only

The harness legacy scorer is unchanged. On this aligned run it reports listed-style precision 0.6362, recall 0.4193, F1 0.4994. Legacy quantity WAPE is 0.3210 for the new default and 0.4085 for `v1sel_v2qty`. Legacy coverage is 0.5910. These figures are not the primary endpoints.

## Measured after the contracted freeze

Protocol `eval-2`. Primary rule `contracted`. Default remains `v1sel_median` on `etl/v3`.

Measured default at the contracted freeze, official eval-2: required F1 0.5724, all-target quantity error 0.5356, comparable cost error 0.6756. After unused-template exclusion in retrieval, the same default is 0.5724 / 0.5398 / 0.6851. Do not treat 0.5356 / 0.6756 as the current runtime.

| Candidate | Required F1 | All-target qty error | Comparable cost error | Outcome |
| --- | ---: | ---: | ---: | --- |
| Default `v1sel_median` | 0.5724 | 0.5356 | 0.6756 | stays default |
| Retrieval / predictor | 0.5724 | 0.5398 | 0.6851 | measured; quantity and cost worse; not merged |
| Supervised experiment H | 0.5784 | 0.5445 | 0.6802 | measured on the official harness; not promoted |

The retrieval measurement used the median for 690 of 690 quantities. Drawing quantities were missing on all 8 folds. Retrieval-scope is now in historical retrieval on this branch; it is a contracted-evidence correction, not a promoted default.

Experiment H item gain is 0.0061, below the 0.02 promotion threshold. Quantity and cost are worse than the default.

Accuracy-recovery hybrid A–E, same folds, after unused-template exclusion and drawing fixes: A 0.5724 / 0.5398 / 0.6851; B 0.5775 / 0.5482 / 0.6893; C 0.5737 / 0.5355 / 0.6819; D 0.5724 / 0.5402 / 0.6864 with 16 drawing-derived lines; E 0.5775 / 0.5487 / 0.6906. None promoted. Details: [HYBRID_ACCURACY_RECOVERY.md](HYBRID_ACCURACY_RECOVERY.md).

External geometry, room-quantity, and BOQ-matcher models are fitted and saved privately. They are not DYAR project models and did not change the default.

Canonical mapping stays opt-in. The high-impact review pack is private. Uncertain mappings stay provisional. 0 matcher auto-approvals.

## Final training pass (owner A–G)

Same protocol, folds, and contracted fingerprint. A–C reused (selection and median quantities do not use drawing-derived amounts). D–G measured after the written-room fallback. Protocol letters D/E/F/I stay unavailable.

| Arm | Required F1 | Qty error | Cost error | Drawing qty | Outcome |
| --- | ---: | ---: | ---: | --- | --- |
| A `v1sel_median` (reused) | 0.5724 | 0.5398 | 0.6851 | 0 / 690 | stays default |
| B canonical + median (reused) | 0.5737 | 0.5355 | 0.6819 | 0 / 698 | not promoted |
| C supervised + median (reused) | 0.5775 | 0.5482 | 0.6893 | 0 / 648 | item +0.0051; not promoted |
| D engineering qty | 0.5724 | 0.5391 | 0.6838 | 28 / 690 | not promoted |
| E D + external wall-to-floor | 0.5724 | 0.5393 | 0.6839 | 28 draw + 8 external | worse than D |
| F billed-rate fill | 0.5724 | 0.5398 | 0.6851 | 0 / 690 | no missing-rate fills |
| G C selection + engineering qty | 0.5775 | 0.5481 | 0.6889 | 23 / 648 | not promoted |

Drawing floor and perimeter: 4 of 8 projects. Ceiling, wall, door, window: 0 of 8. See [FINAL_MODEL_TRAINING_REPORT.md](FINAL_MODEL_TRAINING_REPORT.md).

## Unavailable or not promoted

| Experiment | Status |
| --- | --- |
| D external terminology | Matcher reused. 212 of 270 candidates score above 0.71; 36 blocked on room or surface; 0 auto-approved. 51 high-impact rows exported for owner review. Not a DYAR fold predictor. |
| E drawing measurements | Partial. Floor area on 4 of 8 projects after the written-room fallback. 28 of 690 lines on owner arm D. Not promoted. |
| F external paired projects | Unavailable. No full-building external pair has both inputs and a BOQ. |
| H trained components | Executed on the official harness. Not promoted. Hybrid arm B reuses the same selection with median quantities. Not promoted. |
| I combined | Hybrid arm E scored. Quantity and cost worse than B. Not promoted. Owner G (`owner_hybrid`) also not promoted. |

## Gap to the owner targets

Measured on the retrieval-corrected default `v1sel_median`, contracted required items, except quantity and cost which use the protocol endpoints. Previously published quantity 0.5356 and cost 0.6756 are not this runtime.

| Target | Goal | Measured | Gap |
| --- | ---: | ---: | ---: |
| Precision | 0.85 | 0.5701 | 0.2799 |
| Recall | 0.90 | 0.5896 | 0.3104 |
| F1 | 0.87 | 0.5724 | 0.2976 |
| Quantity WAPE | 0.15 | 0.5398 all-target error | 0.3898 |
| Cost error | 0.10 | 0.6851 comparable cost error | 0.5851 |

Listed precision is 0.6362 and listed recall is 0.4192. Neither target rule reaches the owner goals.
