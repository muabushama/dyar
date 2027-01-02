# Local semantic vision — Phase 7D

Development projects only. The holdout's target workbook was never downloaded, and no holdout data was used in any result (see the sync warning under Reproduce). Nothing left the machine and nothing was paid for. This is not commercial accuracy.

## Result

The default stays **`v1sel_v2qty`**. Local vision identifies rooms and bathroom fixtures well, but it does not measurably improve the predicted BOQ: across 8 folds its only effect on required items is one fewer extra item.

## Model

| | |
| --- | --- |
| Model | SmolVLM2-2.2B-Instruct (`ggml-org/SmolVLM2-2.2B-Instruct-GGUF`, revision `1bc3c9f7`) |
| Licence | Apache-2.0 |
| Quantization | GGUF Q8_0 for the language weights and the vision projector |
| Runtime | llama.cpp `b13893`, CPU, loopback only |
| Hardware | 4 vCPU Xeon, 16 GB RAM, no GPU |
| Not chosen | Qwen2.5-VL-3B: its licence text is non-commercial, although the GGUF mirror is tagged Apache-2.0 |

CPU was sufficient, so there is no Colab notebook and nothing ran on Colab.

| | 5-image pilot | All development renders |
| --- | --- | --- |
| Succeeded / failed | 5 / 0 | 157 / 0 (152 inferred, 5 from cache) |
| Model load | 2.79 s | 2.56 s |
| Mean per image | 15.01 s | 16.45 s (12.24 to 21.2) |
| Peak memory | 5240 MB | 5282 MB |

Light test runs overlapped the start of the full run.

## How it works

1. `render_pages.py` finds the design deck by content, not by file name, and keeps only room renders. Template overlays, repeated images and plan pages are skipped. Earlier phases fed some of those overlays to vision.
2. `vision_semantic.py` asks one closed room question and 21 yes/no questions. Scores come from token probabilities. The model has no free-text channel, so it cannot introduce a brand, quantity or measurement.
3. Views of one room are merged. A family is present at project level only if at least 2 views score 0.80 or more. "Not seen" is claimed only if the relevant rooms were rendered and every render was analysed.
4. `select_items_visual` may offer `optional` items with page references, or downgrade an item to `confirm`. It never makes an item required. Scope written in the project documents outranks it. Quantities stay with V2.
5. Workbook totals sum `required` rows only.

The thresholds were fixed before strategy C was scored.

## Feature quality

Checked against the room names printed on the decks' divider pages. Room type: **99 of 108** labelled views correct (91.7%); 49 views have no label.

| Probe | AUC | Present in an expected room | Present elsewhere |
| --- | --- | --- | --- |
| Toilet | 0.963 | 13/18 | 0/90 |
| Shower | 0.983 | 8/18 | 0/90 |
| Bathtub | 0.854 | 8/18 | 0/90 |
| Washbasin | 0.805 | 4/18 | 1/90 |
| Kitchen cabinets | 0.671 | 1/4 | 2/104 |
| Wardrobe (unreliable) | 0.808 | 24/30 | 24/78 |

"Expected room" is a proxy: not every bathroom view shows every fixture. **Finishes (marble, parquet, wallpaper, ...) have no human-checked labels**, so their accuracy is unknown. The private comparison workbook has a `Render review` sheet with an empty reviewer column for that.

## A / B / C on identical folds

Leave-one-project-out on 8 development projects. Only 4 have render decks; the other 4 use A's result in every arm. Macro averages.

| | A default | B + OpenCV | C + semantic | C, vision also picks quantity neighbours |
| --- | --- | --- | --- | --- |
| Precision | 0.5823 | 0.5823 | 0.5828 | 0.5828 |
| Recall | 0.5730 | 0.5730 | 0.5730 | 0.5730 |
| F1 | 0.5703 | 0.5703 | 0.5707 | 0.5707 |
| F1, render folds only | 0.5635 | 0.5635 | 0.5642 | |
| Missing / extra items (mean) | 59.125 / 54.5 | 59.125 / 54.5 | 59.125 / 54.375 | 59.125 / 54.375 |
| Optional offered / correct (mean) | 0 / 0 | 5.38 / 0 | 22.62 / 0.88 | 22.62 / 0.88 |
| Quantity WAPE | 1.0071 | 1.0071 | 1.0071 | **1.7396** |
| Quantity coverage | 0.6498 | 0.6498 | 0.6498 | 0.6498 |
| Comparable cost WAPE | 11.3528 | 11.3528 | 11.3528 | **22.9489** |
| Arithmetic OK | yes | yes | yes | yes |

- Micro: A matches 600 of 1,036 predicted; C matches 600 of 1,035. Actual items: 1,073.
- About 4% of C's optional items are correct. They are review prompts, not recommendations to price.
- Vision-based neighbours share more items with the target project (mean overlap 0.267 to 0.309; better in 3 of 4) but give worse quantities, so quantities keep text-based neighbours.

**Sensitivity.** With vision, 33 to 69 candidates change per project, of which 0 to 1 are required items. Swapping in another project's evidence changes 2, 2, 5 and 89 candidates: three of the four decks look alike at family level.

## What limits prediction now

1. **Item identity, not vision.** 405 of 1,073 actual items (38%) appear in no other project. Giving the selector perfect family-level vision, taken from the labels, would raise macro F1 only to 0.5769. The next gain needs an owner-reviewed canonical item mapping or more projects.
2. **Too few decks.** Four development projects have renders.
3. **Unchecked finishes.** They need the `Render review` sheet filled in.
4. **Unit `مقط`.** Its mean quantity WAPE is 83.4 in the default itself.

## Reproduce

Needs the private Drive secret, `DYAR_DATA_ROOT` and `DYAR_ARTIFACT_ROOT`. The model download is about 2.6 GB.

**Warning: do not run `sync --development-only` without `--locked-id`.** The older command withheld only the holdout's spreadsheets. It still downloaded that project's other files, and the sync and ETL opened its PDFs to classify them and count pages. That happened in this run: two holdout design PDFs were downloaded and parsed. The sealed sync drops the locked project from the Drive listing by its anonymous id and does not list, download, hash or open its contents. Do not delete the holdout folder: if it is missing, `audit` stops, and an older audit could lock a different project.

```bash
bash scripts/fetch_vlm.sh                          # pinned and checksum-verified
python -m dyar_ai_engine sync --development-only --locked-id <anon id>  # id only on the first run
python -m dyar_ai_engine audit
DYAR_ETL_REPEATED_HEADERS=last python -m dyar_ai_engine etl
python -m dyar_ai_engine external-ingest --external-root <folder with cwicr/>
python -m dyar_ai_engine vision-semantic --pilot   # five renders
python -m dyar_ai_engine vision-semantic           # all renders; cached
python -m dyar_ai_engine vision-compare            # A/B/C tables and workbooks
python -m dyar_ai_engine predict --pipeline v1sel_v2qty_semantic --design <deck.pdf>
```

The CWICR catalogs matter: without them the default's quantity WAPE is 0.9843 instead of the documented 1.0071, with the same F1. The full vision run took 43 minutes; `vision-compare` takes about 7 from cache.

Private outputs, never in git: workbooks, `comparison.json` and run logs in `$DYAR_ARTIFACT_ROOT/mvp/phase7d/`; cached observations in `$DYAR_ARTIFACT_ROOT/mvp/vision-semantic-cache/`.
