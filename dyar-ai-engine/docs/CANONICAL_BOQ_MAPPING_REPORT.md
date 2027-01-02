# Canonical BOQ item mapping

Development projects only. The locked project stayed sealed. This note has no company names, item texts, or prices. Private tables, the review workbook, and the datasets stay outside git.

## What stayed the default

`v1sel_v2qty` is unchanged. The canonical map is a separate pipeline, `v1sel_v2qty_canonical`, and it is off unless that name is chosen. Unreviewed candidates never change an identity.

On ETL v3 the default reproduces the documented reference: macro F1 0.5703, quantity WAPE 0.3955, coverage 0.6110, cost WAPE 0.4164. The WAPE figure is preliminary. On the earlier ETL v2 tables the same default still gives F1 0.5703, WAPE 1.0071, coverage 0.6498, cost WAPE 11.3528.

## Why 405 occurrences match no other development project

Each of the 405 has one strongest reason.

| Reason | Count |
| --- | --- |
| No counterpart found | 212 |
| Equivalent description, not confirmed | 118 |
| Dimension or size | 31 |
| Duplicate inside its own project | 20 |
| Unit difference | 14 |
| Spelling or format | 6 |
| Scope, location, or object | 4 |

No identity had synonyms or a material difference as its strongest reason. Two synonym pairs exist; both stay candidates.

The same 405, split by the quantity evidence:

| Group | All 1,073 occurrences | The 405 |
| --- | --- | --- |
| Contracted quantity present | 658 | 198 |
| Billed, no contracted quantity | 194 | 159 |
| Never billed | 189 | 35 |
| Unresolved, no billing columns | 32 | 13 |

The billed and never-billed readings are inferences from the workbook cells. They are not owner decisions.

## Four states

| State | All 543 identities | The 405 |
| --- | --- | --- |
| Confirmed equivalent | 6 | 4 |
| Candidate, needs review | 244 | 154 |
| Distinct specification | 81 | 66 |
| Genuinely unique | 212 | 181 |

Confirmed means the normalized text, the unit, and the size are the same. Embeddings and synonyms only propose a candidate. A stated difference in size, unit, material, room, or scope stays distinct.

The confirmed rules join 3 groups. Identities go from 543 to 540. Listed occurrences go from 1,073 to 1,072. No group joins different text or a different unit. One group joins lines inside one project.

## Recovered occurrences and F1

Every listed item, the rule used today:

| | Before | After confirmed mapping |
| --- | --- | --- |
| Unmatched occurrences | 405 | 401 |
| Selection F1 | 0.5704 | 0.5714 |

Four occurrences are recovered. Three random merges of the same size give mean selection F1 0.5692 and a 95th percentile of 0.5733, so the gain cannot be told apart from coarser labels.

Contracted or billed only. Never-billed and unresolved lines are left out of the targets. Predictions are unchanged, so lines the model still emits for those items count against precision.

| | Before | After confirmed mapping |
| --- | --- | --- |
| Occurrences kept | 852 | 851 |
| Unmatched occurrences | 373 | 369 |
| Selection F1, both sides restricted | 0.5151 | 0.5167 |
| Default macro F1, listed predictions | 0.4670 | |
| Canonical macro F1, new targets | 0.4686 | |

Four occurrences are recovered under this rule as well. Quantity WAPE stays 0.3955 on the default, because WAPE uses rows that have a quantity.

## Leave-one-project-out, ETL v3, every listed item

| Arm | F1 | Quantity WAPE | Cost WAPE | Coverage |
| --- | --- | --- | --- | --- |
| Default, old targets | 0.5703 | 0.3955 | 0.4164 | 0.6110 |
| Default, new targets | 0.5715 | 0.3954 | 0.4170 | 0.6126 |
| Canonical, old targets | 0.5682 | 0.3955 | 0.4165 | 0.6110 |
| Canonical, new targets | 0.5714 | 0.3941 | 0.4164 | 0.6162 |
| Canonical, new targets, held-out project excluded from the map | 0.5714 | 0.3941 | 0.4164 | 0.6162 |

In every fold the held-out project's text changed 0 training identities. The new identity is a function of one row's text and unit. The held-out-excluded arm matches the full map.

Micro counts for the default on old targets: 600 matched, 1,036 predicted, 1,073 actual.

## Recommendation

Do not turn the confirmed mapping on by default. Keep `v1sel_v2qty_canonical` selectable. The confirmed gain is 4 occurrences and about 0.001 F1, inside the random-merge range. Owner review can still approve candidates; an empty or unsure decision changes nothing.

If every open candidate were accepted, selection F1 would be 0.7015, or 0.6053 when each fold ignores approvals that rest on its own wording. That is an upper bound, not a result. The 60-row workbook ceiling is 0.6293, or 0.5896 fold-safe.

## Review workbook

The workbook is Arabic, right to left, 60 rows, ordered by a real contracted or billed amount first, then by how many projects the pair touches, then by the amount. Each row shows both descriptions, both units, the reason, and an empty decision: same item, different item, or unsure. Import rejects a changed description, an unknown decision, and a pair that is no longer open.

## External text

The public resource catalogue and the Turkish bill of quantities were used for terminology only. Neither shares an identical normalized description with a development item. The Turkish file covers 2.3% of project words and adds 6 words after the catalogue. It does not change a mapping. Catalogue translations support 9 of 42 synonym entries; 28 are too rare in that catalogue to judge.

## Embedding model

`ibm-granite/granite-embedding-107m-multilingual`, revision `d6cffd338414d6a1c1f5decfad5fec62eebc90d5`, Apache-2.0, run locally on CPU. The weights are checked against pinned checksums. Embeddings never confirm a match. Install with `pip install -e ".[canonical-embed]"` and fetch the files with `scripts/fetch_embedder.sh`.

## Datasets

Version 1.1.0, 8 development projects, locked project unused, prices omitted.

| Table | Rows | Label status |
| --- | --- | --- |
| Item matching | 1,437 | 774 actual, 338 derived, 325 unresolved |
| Item applicability | 4,320 | 4,099 actual, 221 provisional |
| Cached vision observations | 157 | provisional |

Matching rows are 630 development pairs and 807 catalogue pairs. Applicability stores the billing status of each listed line. After the confirmed merge, 658 lines are contracted, 193 are billed without a contracted quantity, 189 were never billed, and 32 are unresolved. Never-billed and unresolved lines stay positive examples only as provisional labels. A line absent from a project is a negative example of the listed bill, not of the site.

## Commands

```bash
python -m dyar_ai_engine.canonical embed
python -m dyar_ai_engine.canonical build --billing-evidence PATH
python -m dyar_ai_engine.canonical review-export --billing-evidence PATH
python -m dyar_ai_engine.canonical review-import WORKBOOK
python -m dyar_ai_engine.canonical evaluate --billing-evidence PATH
python -m dyar_ai_engine.canonical datasets --external-root PATH --billing-evidence PATH
```

Set `DYAR_ETL_VERSION=v3` to read the corrected quantities. Without it the commands read v2.
